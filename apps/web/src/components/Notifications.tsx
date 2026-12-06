"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { NOTIFICATION_KINDS, targetExists, timeAgo, unreadCount, type AppNotification } from "@cohivra/shared";
import { useWorkspace } from "@cohivra/shared/react";
import { Icon } from "./icons";
import { Segmented } from "./ui";

interface Center {
  /** null until the first load finishes. */
  items: AppNotification[] | null;
  unread: number;
  error: string;
  /** Said when someone opens a notification whose record is gone or no longer theirs to see. */
  missing: string;
  clearMissing(): void;
  refresh(): Promise<void>;
  markRead(ids: string[]): Promise<void>;
  markAll(): Promise<void>;
  /** Marks it read and opens what it is about, after checking again that the record is still there for this person. */
  open(n: AppNotification): Promise<void>;
}
const Context = createContext<Center | null>(null);
export const useNotifications = () => {
  const value = useContext(Context);
  if (!value) throw new Error("useNotifications must be used inside NotificationsProvider");
  return value;
};

const SYNC_EVERY_MS = 30_000;

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { store, data } = useWorkspace();
  const router = useRouter();
  const source = store.notifications;
  const [items, setItems] = useState<AppNotification[] | null>(null);
  const [error, setError] = useState("");
  const [missing, setMissing] = useState("");
  const latest = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++latest.current;
    try {
      const next = await source.list();
      if (request === latest.current) { setItems(next); setError(""); }
    } catch (e) {
      if (request === latest.current) setError(e instanceof Error ? e.message : "Notifications could not be loaded.");
    }
  }, [source]);

  // Load, then listen: online, the server's live updates and a minute check; on this device, other tabs.
  useEffect(() => {
    let off = () => {};
    let gone = false;
    void (async () => {
      await source.sync?.().catch(() => {});
      if (gone) return;
      await refresh();
      off = source.subscribe(() => void refresh());
    })();
    return () => { gone = true; off(); };
  }, [source, refresh]);

  // On this device nothing runs in the background, so reminders are worked out while the app is open and caught up on opening.
  useEffect(() => {
    if (!source.sync) return;
    const run = () => void source.sync!().then(refresh, () => {});
    const timer = setInterval(run, SYNC_EVERY_MS);
    const soon = setTimeout(run, 500);
    return () => { clearInterval(timer); clearTimeout(soon); };
  }, [source, refresh, data]);

  const markRead = useCallback(async (ids: string[]) => {
    const now = new Date().toISOString();
    setItems((list) => list?.map((n) => (ids.includes(n.id) && !n.read_at ? { ...n, read_at: now } : n)) ?? list);
    try { await source.markRead(ids); } catch (e) { setError(e instanceof Error ? e.message : "That could not be saved."); await refresh(); }
  }, [source, refresh]);

  const markAll = useCallback(async () => {
    const now = new Date().toISOString();
    setItems((list) => list?.map((n) => (n.read_at ? n : { ...n, read_at: now })) ?? list);
    try { await source.markAllRead(); } catch (e) { setError(e instanceof Error ? e.message : "That could not be saved."); await refresh(); }
  }, [source, refresh]);

  const open = useCallback(async (n: AppNotification) => {
    if (!n.read_at) void markRead([n.id]);
    if (!targetExists(n, data)) {
      setMissing("That item is no longer available to you. It may have been deleted, or you may no longer have access to it.");
      return;
    }
    setMissing("");
    router.push(n.link, { transitionTypes: ["nav-forward"] });
  }, [data, markRead, router]);

  const value = useMemo<Center>(() => ({
    items, unread: items ? unreadCount(items) : 0, error, missing, clearMissing: () => setMissing(""), refresh, markRead, markAll, open,
  }), [items, error, missing, refresh, markRead, markAll, open]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

const TONES = { info: "bg-accent-soft text-accent", good: "bg-signal-soft text-signal", warn: "bg-sunken text-ink", alert: "bg-danger-soft text-danger" } as const;
const ICONS = { info: "bell", good: "done", warn: "clock", alert: "alert" } as const;

export function NotificationItem({ n, onOpen }: { n: AppNotification; onOpen?: () => void }) {
  const { open, markRead } = useNotifications();
  const { data } = useWorkspace();
  const kind = NOTIFICATION_KINDS[n.kind];
  const unread = !n.read_at;
  const project = n.project_id ? data.projects.find((p) => p.id === n.project_id)?.name : undefined;
  return (
    <li className="relative">
      <div className="row items-start! gap-3!">
        <button type="button" className="flex min-w-0 flex-1 items-start gap-3 text-left" onClick={() => { void open(n); onOpen?.(); }}>
          <span aria-hidden="true" className={`mt-0.5 grid size-9 shrink-0 place-items-center rounded-full ${TONES[kind.tone]}`}><Icon name={ICONS[kind.tone]} className="size-[1.125rem]" /></span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2">
              <span className={`min-w-0 truncate text-[0.9375rem] ${unread ? "font-semibold" : "font-medium"}`}>{n.title}</span>
              {unread && <span className="size-2 shrink-0 rounded-full bg-accent"><span className="sr-only">Unread</span></span>}
            </span>
            <span className="mt-0.5 line-clamp-2 block text-[0.8125rem] text-muted">{n.body}</span>
            <span className="mt-1 block truncate text-[0.75rem] text-muted">{kind.label}{project ? ` · ${project}` : ""} · {timeAgo(n.created_at)}</span>
          </span>
        </button>
        <span className="flex shrink-0 flex-col items-end gap-1">
          {n.data.join_url && <a href={n.data.join_url} target="_blank" rel="noopener noreferrer" className="btn-primary min-h-9! px-3! text-[0.8125rem]!">Join meeting</a>}
          {unread && <button type="button" className="pressable grid size-9 place-items-center rounded-full text-muted hover:bg-sunken hover:text-ink" aria-label={`Mark "${n.title}" as read`} title="Mark as read" onClick={() => void markRead([n.id])}><Icon name="check" className="size-4" /></button>}
        </span>
      </div>
    </li>
  );
}

/** The list with its filter, mark-all and its loading, error and empty states. Used by the dropdown and the full page. */
export function NotificationList({ limit, onOpen }: { limit?: number; onOpen?: () => void }) {
  const { items, error, refresh, unread, markAll, missing, clearMissing } = useNotifications();
  const [view, setView] = useState<"all" | "unread">("all");
  const shown = (items ?? []).filter((n) => view === "all" || !n.read_at);
  const list = limit ? shown.slice(0, limit) : shown;
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-3">
        <Segmented label="Show" value={view} onChange={setView} options={[{ id: "all", label: "All" }, { id: "unread", label: unread ? `Unread (${unread})` : "Unread" }]} />
        <button type="button" className="btn-quiet min-h-10! px-3! text-[0.8125rem]!" disabled={!unread} onClick={() => void markAll()}><Icon name="check" className="size-4" />Mark all read</button>
      </div>
      {missing && (
        <p role="alert" className="mb-2 flex items-start justify-between gap-3 rounded-2xl bg-sunken px-4 py-3 text-sm">
          <span>{missing}</span>
          <button type="button" className="shrink-0 font-semibold underline" onClick={clearMissing}>OK</button>
        </p>
      )}
      {error && !items ? (
        <div role="alert" className="rounded-2xl bg-danger-soft px-4 py-5 text-center text-sm text-danger">
          <p>{error}</p>
          <button type="button" className="btn-quiet mt-3" onClick={() => void refresh()}>Try again</button>
        </div>
      ) : !items ? (
        <p role="status" className="px-2 py-8 text-center text-sm text-muted">Loading notifications…</p>
      ) : list.length ? (
        <>
          {error && <p role="alert" className="mb-2 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
          <ul className="group-list">{list.map((n) => <NotificationItem key={n.id} n={n} onOpen={onOpen} />)}</ul>
        </>
      ) : (
        <div className="px-4 py-10 text-center text-[0.9375rem] text-muted">
          <span className="mx-auto mb-3 grid size-12 place-items-center rounded-full bg-accent-soft text-accent"><Icon name="bell" className="size-6" /></span>
          {view === "unread" && items.length ? "You are all caught up." : "Nothing yet. Reminders and updates about your tasks and meetings will appear here."}
        </div>
      )}
    </div>
  );
}

/** The bell. On a computer it opens a panel; on a phone it opens the notifications screen. */
export function NotificationBell({ className = "" }: { className?: string }) {
  const { unread } = useNotifications();
  const router = useRouter();
  const [shown, setShown] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!shown) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setShown(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setShown(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", key); };
  }, [shown]);

  const label = unread ? `Notifications, ${unread} unread` : "Notifications";
  return (
    <div ref={box} className={`relative ${className}`}>
      <button type="button" aria-label={label} title="Notifications" aria-expanded={shown} aria-haspopup="dialog"
        className="pressable relative grid size-11 place-items-center rounded-full text-ink hover:bg-sunken"
        onClick={() => { if (window.matchMedia("(max-width: 767px)").matches) router.push("/notifications", { transitionTypes: ["nav-forward"] }); else setShown(!shown); }}>
        <Icon name="bell" />
        {unread > 0 && <span aria-hidden="true" className="tabular absolute right-1 top-1 grid min-w-[1.125rem] place-items-center rounded-full bg-danger px-1 text-[0.6875rem] font-bold leading-[1.125rem] text-white">{unread > 99 ? "99+" : unread}</span>}
      </button>
      {shown && (
        <div role="dialog" aria-label="Notifications" className="material absolute right-0 top-full z-40 mt-2 w-[min(26rem,calc(100vw-2rem))] rounded-2xl border border-line p-3 shadow-xl">
          <div className="mb-2 flex items-center justify-between px-1">
            <h2 className="text-lg font-bold tracking-[-0.015em]">Notifications</h2>
            <Link href="/notifications" className="text-[0.9375rem] font-medium text-accent hover:underline" onClick={() => setShown(false)}>See all</Link>
          </div>
          <div className="max-h-[min(30rem,70dvh)] overflow-y-auto overscroll-contain"><NotificationList limit={8} onOpen={() => setShown(false)} /></div>
        </div>
      )}
    </div>
  );
}
