import type { SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_PREFS, type AppNotification, type NotificationPrefs, type NotificationSource } from './notifications';
import { uuid } from './store';

const COLUMNS = 'id,kind,title,body,task_id,meeting_id,project_id,link,data,dedupe_key,created_at,read_at';
const SHOWN = 200;
/** Checks again this often in case a live update was missed, for example while the phone was asleep. */
const RECHECK_MS = 60_000;

function check<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

/**
 * Notifications kept in the database. The server writes them (when something happens, and every minute for
 * reminders); this only reads them and marks them read. Read status lives in the database, so every device agrees.
 */
export function createCloudNotifications(db: SupabaseClient, workspaceId: string, userId: string): NotificationSource {
  return {
    async list() {
      const rows = check(await db.from('notifications').select(COLUMNS)
        .or(`workspace_id.eq.${workspaceId},kind.eq.workspace_invite`)
        .order('created_at', { ascending: false }).limit(SHOWN));
      return (rows ?? []) as AppNotification[];
    },
    async markRead(ids) {
      if (ids.length) check(await db.rpc('mark_notifications_read', { ids }));
    },
    async markAllRead() {
      check(await db.rpc('mark_all_notifications_read'));
    },
    async getPrefs() {
      const row = check(await db.from('notification_prefs').select('due_soon_hours,unstarted_hours,overdue_repeat_hours,meeting_minutes,muted_kinds').eq('user_id', userId).maybeSingle());
      return { ...DEFAULT_PREFS, ...(row as Partial<NotificationPrefs> | null) };
    },
    async savePrefs(prefs) {
      check(await db.from('notification_prefs').upsert({ user_id: userId, ...prefs } as never));
    },
    subscribe(onChange) {
      const channel = db.channel(`notifications:${userId}:${uuid()}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `recipient_id=eq.${userId}` }, onChange)
        .subscribe();
      const timer = setInterval(onChange, RECHECK_MS);
      const visible = () => { if (document.visibilityState === 'visible') onChange(); };
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', visible);
      return () => {
        clearInterval(timer);
        if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', visible);
        void db.removeChannel(channel);
      };
    },
  };
}
