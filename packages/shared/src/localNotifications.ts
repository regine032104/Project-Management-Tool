import type { KeyValue } from './local';
import { DEFAULT_PREFS, deviceZone, dueReminders, isStaleReminder, type AppNotification, type NotificationPrefs, type NotificationSource } from './notifications';
import { uuid } from './store';
import type { Snapshot } from './types';

export const NOTIFICATIONS_KEY = 'cohivra.notifications.v1';
const KEEP = 300;

interface Saved { items: AppNotification[]; prefs: NotificationPrefs }

export interface LocalNotificationOptions {
  storage: KeyValue;
  read: () => Promise<Snapshot>;
  lock?: <T>(work: () => Promise<T>) => Promise<T>;
  channel?: { announce(): void; listen(onChange: () => void): () => void };
  now?: () => Date;
}

/**
 * Notifications for the personal mode: the reminders are worked out from the saved work whenever the app is open,
 * kept on this device, and caught up when it is opened again. With no account there is no server to do it in the background.
 */
export function createLocalNotifications({ storage, read, lock = (work) => work(), channel, now = () => new Date() }: LocalNotificationOptions): NotificationSource {
  let queue: Promise<unknown> = Promise.resolve();

  async function load(): Promise<Saved> {
    const raw = await storage.getItem(NOTIFICATIONS_KEY);
    if (!raw) return { items: [], prefs: DEFAULT_PREFS };
    try {
      const saved = JSON.parse(raw) as Partial<Saved>;
      return { items: saved.items ?? [], prefs: { ...DEFAULT_PREFS, ...saved.prefs } };
    } catch {
      return { items: [], prefs: DEFAULT_PREFS };
    }
  }
  function change<T>(work: (saved: Saved) => T | Promise<T>, announce = true): Promise<T> {
    const run = queue.then(() => lock(async () => {
      const saved = await load();
      const result = await work(saved);
      saved.items = saved.items.sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, KEEP);
      await storage.setItem(NOTIFICATIONS_KEY, JSON.stringify(saved));
      if (announce) channel?.announce();
      return result;
    }));
    queue = run.catch(() => {});
    return run;
  }

  return {
    list: async () => (await queue.then(load)).items.sort((a, b) => b.created_at.localeCompare(a.created_at)),
    markRead: (ids) => change((saved) => {
      const at = now().toISOString();
      for (const n of saved.items) if (ids.includes(n.id) && !n.read_at) n.read_at = at;
    }),
    markAllRead: () => change((saved) => {
      const at = now().toISOString();
      for (const n of saved.items) n.read_at ??= at;
    }),
    getPrefs: async () => (await queue.then(load)).prefs,
    savePrefs: (prefs) => change((saved) => { saved.prefs = prefs; }),
    async sync(at = now()) {
      const snapshot = await read();
      const zone = snapshot.workspace.time_zone ?? deviceZone();
      await change((saved) => {
        // Reminders that no longer match the work are taken back before new ones are made.
        saved.items = saved.items.filter((n) => !isStaleReminder(n, snapshot, snapshot.userId));
        const have = new Set(saved.items.map((n) => n.dedupe_key));
        for (const d of dueReminders(snapshot, saved.prefs, { zone, me: snapshot.userId, now: at.getTime() })) {
          if (saved.prefs.muted_kinds.includes(d.kind) || have.has(d.dedupe_key)) continue;
          have.add(d.dedupe_key);
          saved.items.push({ ...d, id: uuid(), read_at: null });
        }
      });
    },
    subscribe: (onChange) => channel?.listen(onChange) ?? (() => {}),
  };
}
