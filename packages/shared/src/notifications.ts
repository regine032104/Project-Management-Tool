import type { Snapshot, Task } from './types';

export type NotificationKind =
  | 'task_assigned' | 'task_unassigned' | 'task_rescheduled' | 'task_status' | 'task_submitted' | 'task_late_submission'
  | 'submission_result' | 'task_completed' | 'task_approved' | 'task_changes_requested' | 'task_comment' | 'mention'
  | 'due_soon' | 'overdue' | 'not_started'
  | 'meeting_invited' | 'meeting_changed' | 'meeting_cancelled' | 'meeting_reminder' | 'minutes_approved'
  | 'workspace_invite' | 'invite_accepted' | 'member_joined' | 'role_changed';

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  task_id: string | null;
  meeting_id: string | null;
  project_id: string | null;
  /** Where it opens inside the app. */
  link: string;
  data: { join_url?: string };
  /** The same event for the same person is stored once. */
  dedupe_key: string;
  created_at: string;
  read_at: string | null;
}
export type DraftNotification = Omit<AppNotification, 'id' | 'read_at'>;

export interface NotificationPrefs {
  /** Hours before a deadline. The nearest one that has passed is the one sent. */
  due_soon_hours: number[];
  /** Hours before the deadline to warn about a To do task that has no start time. 0 switches it off. */
  unstarted_hours: number;
  /** 0 sends the overdue alert once. Any other number repeats it that many hours apart. */
  overdue_repeat_hours: number;
  /** Minutes before a meeting starts. 0 is the start itself. */
  meeting_minutes: number[];
  muted_kinds: NotificationKind[];
}
export const DEFAULT_PREFS: NotificationPrefs = { due_soon_hours: [24, 1], unstarted_hours: 48, overdue_repeat_hours: 0, meeting_minutes: [1440, 15, 0], muted_kinds: [] };

export interface NotificationSource {
  list(): Promise<AppNotification[]>;
  markRead(ids: string[]): Promise<void>;
  markAllRead(): Promise<void>;
  getPrefs(): Promise<NotificationPrefs>;
  savePrefs(prefs: NotificationPrefs): Promise<void>;
  /** On this device only: makes the reminders that are due now. Online, the server does this every minute, even when no one has the app open. */
  sync?(now?: Date): Promise<void>;
  /** Calls back when notifications change, on this device or another. Returns an unsubscribe function. */
  subscribe(onChange: () => void): () => void;
}

export type NotificationTone = 'info' | 'good' | 'warn' | 'alert';
/** What each kind of notification is called, how it should look, and who it is meant for. */
export const NOTIFICATION_KINDS: Record<NotificationKind, { label: string; tone: NotificationTone; group: 'Tasks' | 'Reminders' | 'Meetings' | 'People' }> = {
  task_assigned: { label: 'Task assigned', tone: 'info', group: 'Tasks' },
  task_unassigned: { label: 'Task reassigned', tone: 'info', group: 'Tasks' },
  task_rescheduled: { label: 'Deadline changed', tone: 'warn', group: 'Tasks' },
  task_status: { label: 'Status changed', tone: 'info', group: 'Tasks' },
  task_submitted: { label: 'Ready for review', tone: 'info', group: 'Tasks' },
  task_late_submission: { label: 'Late submission', tone: 'alert', group: 'Tasks' },
  submission_result: { label: 'Submission', tone: 'good', group: 'Tasks' },
  task_completed: { label: 'Task completed', tone: 'good', group: 'Tasks' },
  task_approved: { label: 'Approved', tone: 'good', group: 'Tasks' },
  task_changes_requested: { label: 'Changes requested', tone: 'warn', group: 'Tasks' },
  task_comment: { label: 'Comment', tone: 'info', group: 'Tasks' },
  mention: { label: 'Mention', tone: 'info', group: 'Tasks' },
  due_soon: { label: 'Due soon', tone: 'warn', group: 'Reminders' },
  overdue: { label: 'Overdue', tone: 'alert', group: 'Reminders' },
  not_started: { label: 'Not started', tone: 'warn', group: 'Reminders' },
  meeting_invited: { label: 'Meeting invitation', tone: 'info', group: 'Meetings' },
  meeting_changed: { label: 'Meeting changed', tone: 'warn', group: 'Meetings' },
  meeting_cancelled: { label: 'Meeting cancelled', tone: 'alert', group: 'Meetings' },
  meeting_reminder: { label: 'Meeting reminder', tone: 'info', group: 'Meetings' },
  minutes_approved: { label: 'Minutes approved', tone: 'good', group: 'Meetings' },
  workspace_invite: { label: 'Invitation', tone: 'info', group: 'People' },
  invite_accepted: { label: 'Invitation accepted', tone: 'good', group: 'People' },
  member_joined: { label: 'New member', tone: 'good', group: 'People' },
  role_changed: { label: 'Role changed', tone: 'info', group: 'People' },
};

/** Reminders are made by the scheduler from current data. When the data moves on, an unread one is taken back. */
export const REMINDER_KINDS: NotificationKind[] = ['due_soon', 'overdue', 'not_started', 'meeting_reminder'];

// ---- Time zones and deadlines -------------------------------------------------------------------------------

export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

function validZone(zone: string): string {
  try { new Intl.DateTimeFormat('en-US', { timeZone: zone }); return zone; } catch { return 'UTC'; }
}

/** How far the zone is ahead of UTC at that moment, in milliseconds. */
export function zoneOffsetMs(zone: string, at: number): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: validZone(zone), hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(at));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')) - Math.floor(at / 1000) * 1000;
}

/** The moment a calendar day (plus some days) begins in that zone. */
export function startOfDay(date: string, zone: string, plusDays = 0): number {
  const [y, m, d] = date.split('-').map(Number);
  const guess = Date.UTC(y!, m! - 1, d! + plusDays);
  const once = guess - zoneOffsetMs(zone, guess);
  return guess - zoneOffsetMs(zone, once);
}

/** A date-only deadline ends when its day ends in the workspace's time zone. */
export const deadlineOf = (due: string, zone: string = deviceZone()) => startOfDay(due, zone, 1);

export interface SubmissionResult { late: boolean; title: string; detail: string }
/** The result of handing work in, worked out from the saved submission time and the deadline. */
export function submissionResult(task: Pick<Task, 'submitted_at' | 'submitted_late' | 'due_date' | 'title'>, zone: string = deviceZone()): SubmissionResult | null {
  if (!task.submitted_at) return null;
  const late = !!task.submitted_late;
  if (!task.due_date) return { late: false, title: 'Submitted', detail: `Handed in ${formatWhen(Date.parse(task.submitted_at), zone)}. This task has no deadline.` };
  const gap = Date.parse(task.submitted_at) - deadlineOf(task.due_date, zone);
  return late
    ? { late, title: 'Submitted late', detail: `Handed in ${formatWhen(Date.parse(task.submitted_at), zone)}, ${spanText(gap)} after the deadline.` }
    : { late, title: 'Submitted on time', detail: `Handed in ${formatWhen(Date.parse(task.submitted_at), zone)}, before the deadline.` };
}

/** Whether work handed in at this moment is late. The server decides this for real; the device store uses it too. */
export const isLate = (due: string | null, at: number, zone: string = deviceZone()) => !!due && at >= deadlineOf(due, zone);

export function formatWhen(at: number, zone: string = deviceZone()): string {
  return new Date(at).toLocaleString(undefined, { timeZone: validZone(zone), weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** "35 minutes", "2 hours", "3 days". */
export function spanText(ms: number): string {
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return 'less than a minute';
  if (minutes < 60) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  const hours = Math.floor(minutes / 60);
  if (ms < 2 * 86400000) return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  return `${Math.floor(ms / 86400000)} days`;
}

/** "just now", "5 min ago", "3 h ago", "Yesterday", "Dec 4". */
export function timeAgo(iso: string, now: number = Date.now()): string {
  const gap = now - Date.parse(iso);
  if (gap < 60000) return 'just now';
  if (gap < 3600000) return `${Math.floor(gap / 60000)} min ago`;
  if (gap < 86400000) return `${Math.floor(gap / 3600000)} h ago`;
  if (gap < 2 * 86400000) return 'Yesterday';
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

// ---- Reminders made on this device --------------------------------------------------------------------------

export interface ReminderOptions { zone: string; me: string; now: number }

const draft = (kind: NotificationKind, title: string, body: string, link: string, key: string, ids: { task?: string; meeting?: string; project?: string | null }, join?: string): DraftNotification => ({
  kind, title, body, link, dedupe_key: key, created_at: new Date().toISOString(), data: join ? { join_url: join } : {},
  task_id: ids.task ?? null, meeting_id: ids.meeting ?? null, project_id: ids.project ?? null,
});

const joinLink = (link?: string) => (link && /^https?:\/\//i.test(link) ? link : undefined);

/**
 * The reminders that are due on this device right now, with the same rules the server uses:
 * due soon (the nearest passed time only), not started, overdue and not yet submitted, and meetings.
 * With no account there is one person, so tasks that nobody is assigned to are theirs.
 */
export function dueReminders(s: Pick<Snapshot, 'tasks' | 'meetings'>, prefs: NotificationPrefs, { zone, me, now }: ReminderOptions): DraftNotification[] {
  const out: DraftNotification[] = [];
  const stamp = new Date(now).toISOString();
  const add = (n: DraftNotification) => out.push({ ...n, created_at: stamp });
  for (const t of s.tasks) {
    if ((t.status !== 'todo' && t.status !== 'in_progress') || (t.assignee_id && t.assignee_id !== me)) continue;
    const deadline = t.due_date ? deadlineOf(t.due_date, zone) : null;
    const link = `/tasks/${t.id}`;
    const ids = { task: t.id, project: t.project_id };
    if (deadline !== null && now < deadline) {
      const hours = Math.min(...prefs.due_soon_hours.filter((h) => now >= deadline - h * 3600000), Infinity);
      if (Number.isFinite(hours)) add(draft('due_soon', `Due in ${spanText(deadline - now)}`, `"${t.title}" is due ${formatWhen(deadline - 1000, zone)} (end of the day).${t.status === 'todo' ? ' It has not been started.' : ''}`, link, `due:${t.id}:${t.due_date}:${hours}`, ids));
    }
    if (t.status === 'todo' && (deadline === null || now < deadline)) {
      const start = t.start_at ? Date.parse(t.start_at) : null;
      if (start !== null && now >= start) add(draft('not_started', 'Time to start', `"${t.title}" was meant to start ${formatWhen(start, zone)} and is still To do.`, link, `notstarted:${t.id}:${Math.floor(start / 1000)}`, ids));
      else if (start === null && deadline !== null && prefs.unstarted_hours > 0 && now >= deadline - prefs.unstarted_hours * 3600000) {
        add(draft('not_started', 'Not started yet', `"${t.title}" is still To do and is due ${formatWhen(deadline - 1000, zone)}.`, link, `notstarted:${t.id}:due:${t.due_date}`, ids));
      }
    }
    if (deadline !== null && now >= deadline) {
      add(draft('overdue', 'Overdue', `"${t.title}" was due ${formatWhen(deadline - 1000, zone)} and has not been submitted.`, link, `overdue:${t.id}:${t.due_date}:0`, ids));
      const every = prefs.overdue_repeat_hours * 3600000;
      if (every > 0 && now - deadline >= every) {
        add(draft('overdue', 'Still overdue', `"${t.title}" is ${spanText(now - deadline)} past its deadline.`, link, `overdue:${t.id}:${t.due_date}:${Math.floor((now - deadline) / every)}`, ids));
      }
    }
    // The person who just handed work in sees the result at once.
  }
  for (const t of s.tasks) {
    if (!t.submitted_at || now - Date.parse(t.submitted_at) > 10 * 60000 || (t.assignee_id && t.assignee_id !== me)) continue;
    const result = submissionResult(t, zone);
    if (result) add(draft('submission_result', result.title, `"${t.title}": ${result.detail}`, `/tasks/${t.id}`, `result:${t.id}:${t.submitted_at}`, { task: t.id, project: t.project_id }));
  }
  for (const m of s.meetings) {
    if (m.status !== 'scheduled') continue;
    const mine = !m.attendee_ids.length || m.attendee_ids.includes(me) || m.organizer_id === me;
    const starts = Date.parse(m.starts_at);
    if (!mine || now >= starts + m.duration_minutes * 60000 || starts - now > 2 * 86400000) continue;
    const times = m.reminder_minutes && m.reminder_minutes > 0 ? [...prefs.meeting_minutes, m.reminder_minutes] : prefs.meeting_minutes;
    const minutes = Math.min(...times.filter((x) => now >= starts - x * 60000), Infinity);
    if (!Number.isFinite(minutes)) continue;
    const key = `meet:${m.id}:${Math.floor(starts / 1000)}:${minutes}`;
    const link = `/meetings/${m.id}`;
    const ids = { meeting: m.id, project: m.project_id };
    if (now < starts) add(draft('meeting_reminder', `Starts in ${spanText(starts - now)}`, `"${m.title}" is on ${formatWhen(starts, zone)}.`, link, key, ids, joinLink(m.video_link)));
    else if (minutes === 0) add(draft('meeting_reminder', 'Starting now', `"${m.title}" is starting now.`, link, key, ids, joinLink(m.video_link)));
  }
  return out;
}

/**
 * Whether an unread reminder no longer matches the data: the task was finished or moved, the deadline or start time
 * changed, or the meeting was cancelled or moved. Such a reminder is taken back, so nothing stale is left behind.
 */
export function isStaleReminder(n: Pick<AppNotification, 'kind' | 'dedupe_key' | 'read_at'>, s: Pick<Snapshot, 'tasks' | 'meetings'>, me: string): boolean {
  if (n.read_at || !REMINDER_KINDS.includes(n.kind)) return false;
  const [type, id, third] = n.dedupe_key.split(':');
  if (type === 'meet') {
    const m = s.meetings.find((x) => x.id === id);
    return !m || m.status !== 'scheduled' || String(Math.floor(Date.parse(m.starts_at) / 1000)) !== third;
  }
  const t = s.tasks.find((x) => x.id === id);
  if (!t || (t.status !== 'todo' && t.status !== 'in_progress') || (t.assignee_id && t.assignee_id !== me)) return true;
  if (type === 'notstarted' && third === 'due') return t.status !== 'todo' || !!t.start_at || t.due_date !== n.dedupe_key.split(':')[3];
  if (type === 'notstarted') return t.status !== 'todo' || !t.start_at || String(Math.floor(Date.parse(t.start_at) / 1000)) !== third;
  return t.due_date !== third;
}

export const unreadCount = (items: AppNotification[]) => items.filter((n) => !n.read_at).length;

/** Whether the record a notification points at is still there for this person. Opening it checks again. */
export function targetExists(n: Pick<AppNotification, 'task_id' | 'meeting_id' | 'kind'>, s: Pick<Snapshot, 'tasks' | 'meetings'>): boolean {
  if (n.kind === 'workspace_invite') return true;
  if (n.task_id && !s.tasks.some((t) => t.id === n.task_id)) return false;
  if (n.meeting_id && !s.meetings.some((m) => m.id === n.meeting_id)) return false;
  return true;
}
