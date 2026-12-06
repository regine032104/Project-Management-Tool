import type { GroupColor } from './tokens';
import type { Meeting, Priority, Project, Snapshot, Task, TaskStatus } from './types';

export const STATUSES: { id: TaskStatus; label: string }[] = [
  { id: 'backlog', label: 'Later' },
  { id: 'todo', label: 'To do' },
  { id: 'in_progress', label: 'In progress' },
  { id: 'in_review', label: 'In review' },
  { id: 'done', label: 'Done' },
];
export const BOARD_STATUSES = STATUSES.filter((s) => s.id !== 'backlog');
export const PRIORITIES: Priority[] = ['low', 'medium', 'high', 'urgent'];
export const priorityLabel = (p: Priority) => p[0]!.toUpperCase() + p.slice(1);

export const statusLabel = (s: TaskStatus) => STATUSES.find((x) => x.id === s)?.label ?? s;

export const DUPLICATE_PROJECT_NAME = 'A project with that name already exists.';
export const projectNameKey = (name: string) => name.trim().toLowerCase();

export function projectNameTaken(projects: Project[], name: string) {
  const key = projectNameKey(name);
  return projects.some((project) => projectNameKey(project.name) === key);
}

/** "Field study" -> "FIELD"; always satisfies the database key format and avoids taken keys. */
export function projectKey(name: string, taken: string[]): string {
  const letters = name.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^[0-9]+/, '');
  const base = (letters.length >= 2 ? letters : `${letters}PRJ`).slice(0, 5);
  let key = base;
  for (let n = 2; taken.includes(key); n += 1) key = `${base}${n}`;
  return key;
}

export interface BoardGroup { id: 'active' | 'later' | 'done'; title: string; color: GroupColor; statuses: TaskStatus[]; addStatus: TaskStatus }

/** The groups of a project: what is being worked on, what can wait and what is finished. */
export const BOARD_GROUPS: BoardGroup[] = [
  { id: 'active', title: 'Active', color: 'blue', statuses: ['todo', 'in_progress', 'in_review'], addStatus: 'todo' },
  { id: 'later', title: 'Later', color: 'purple', statuses: ['backlog'], addStatus: 'backlog' },
  { id: 'done', title: 'Done', color: 'green', statuses: ['done'], addStatus: 'done' },
];

export type MomState = 'missing' | 'draft' | 'done';
export const MOM_LABELS: Record<MomState, string> = { missing: 'Not written', draft: 'Draft', done: 'Done' };
export const MEETING_STATUSES = [{ id: 'scheduled', label: 'Planned' }, { id: 'held', label: 'Done' }, { id: 'cancelled', label: 'Cancelled' }] as const;

/** Minutes are a draft once something is written, and done when the meeting is marked as done. */
export function momState(m: Pick<Meeting, 'minutes' | 'decisions' | 'status' | 'has_mom' | 'approved_at'>): MomState {
  if (!m.has_mom && !m.minutes.trim() && !m.decisions.trim()) return 'missing';
  return m.approved_at || m.status === 'held' ? 'done' : 'draft';
}

export interface MeetingGroup { id: 'upcoming' | 'past' | 'cancelled'; title: string; color: GroupColor; meetings: Meeting[] }

export function meetingGroups(meetings: Meeting[], now = new Date()): MeetingGroup[] {
  const time = (m: Meeting) => Date.parse(m.starts_at);
  const upcoming = (m: Meeting) => m.status === 'scheduled' && time(m) + m.duration_minutes * 60000 >= now.getTime();
  return [
    { id: 'upcoming', title: 'Upcoming', color: 'blue', meetings: meetings.filter(upcoming).sort((a, b) => time(a) - time(b)) },
    { id: 'past', title: 'Past', color: 'green', meetings: meetings.filter((m) => m.status !== 'cancelled' && !upcoming(m)).sort((a, b) => time(b) - time(a)) },
    { id: 'cancelled', title: 'Cancelled', color: 'gray', meetings: meetings.filter((m) => m.status === 'cancelled').sort((a, b) => time(b) - time(a)) },
  ];
}

export const myRecordings = (s: Pick<Snapshot, 'recordings' | 'userId'>) =>
  s.recordings.filter((r) => r.created_by === s.userId).sort((a, b) => b.created_at.localeCompare(a.created_at));

export const byPosition = (a: Task, b: Task) => a.position - b.position || a.number - b.number;

/** Position that places a card before `beforeId` in a column, or at its end. Only the moved card changes. */
export function positionFor(column: Task[], movedId: string, beforeId?: string): number {
  const others = column.filter((t) => t.id !== movedId).sort(byPosition);
  const index = beforeId ? others.findIndex((t) => t.id === beforeId) : -1;
  if (index === -1) return (others.at(-1)?.position ?? 0) + 1;
  const next = others[index].position;
  const previous = index === 0 ? next - 1 : others[index - 1].position;
  return (previous + next) / 2;
}

export function localDate(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const isOverdue = (task: Task, today = localDate()) =>
  task.status !== 'done' && !!task.due_date && task.due_date < today;

/** Whether this person is the one doing the task. With nobody assigned, anyone can. Everyone else can read the work and comment on it. */
export const doesTask = (task: Task, userId: string) => !task.assignee_id || task.assignee_id === userId;

export type DueFilter = '' | 'overdue' | 'today' | 'week' | 'none';
export const DUE_FILTERS: { id: DueFilter; label: string }[] = [{ id: '', label: 'Any date' }, { id: 'overdue', label: 'Overdue' }, { id: 'today', label: 'Due today' }, { id: 'week', label: 'Due in 7 days' }, { id: 'none', label: 'No date' }];

/**
 * The choices for filtering by status: one for each real status, and nothing that only repeats them.
 * "Not done" is the same as picking every status except Done, so it shows only while a link such as Home's "Open tasks" has set it.
 * "Later" is left out because it means the same as "To do" for finding work; its tasks have their own section in the table.
 */
export const statusFilters = (current?: string): { id: string; label: string }[] => [
  { id: '', label: 'Any status' },
  ...(current === 'open' ? [{ id: 'open', label: 'Not done' }] : []),
  ...STATUSES.filter((s) => s.id !== 'backlog'),
];
export interface TaskFilter { query?: string; project?: string; status?: TaskStatus | 'open' | ''; priority?: Priority | ''; person?: string; due?: DueFilter }

export function filterTasks(tasks: Task[], f: TaskFilter, now = new Date()): Task[] {
  const today = localDate(now);
  const week = localDate(new Date(now.getTime() + 7 * 86400000));
  const query = (f.query ?? '').trim().toLowerCase();
  return tasks.filter((t) =>
    (!f.project || t.project_id === f.project)
    && (!f.status || (f.status === 'open' ? t.status !== 'done' : t.status === f.status))
    && (!f.priority || t.priority === f.priority)
    && (!f.person || t.assignee_id === f.person)
    && (!f.due || (f.due === 'overdue' ? isOverdue(t, today) : f.due === 'none' ? !t.due_date : f.due === 'today' ? t.due_date === today : !!t.due_date && t.due_date >= today && t.due_date <= week))
    && (!query || `${t.title} ${t.description}`.toLowerCase().includes(query)));
}

export const FILE_KINDS = [
  { id: 'pdf', label: 'PDF' }, { id: 'document', label: 'Documents' }, { id: 'sheet', label: 'Spreadsheets' }, { id: 'slides', label: 'Slides' },
  { id: 'image', label: 'Images' }, { id: 'media', label: 'Audio and video' }, { id: 'other', label: 'Other' },
] as const;
export type FileKind = (typeof FILE_KINDS)[number]['id'];

export function fileKind(name: string, mime = ''): FileKind {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  if (ext === 'pdf' || mime === 'application/pdf') return 'pdf';
  if (['doc', 'docx', 'odt', 'rtf', 'txt', 'md', 'markdown', 'html', 'htm', 'pages'].includes(ext)) return 'document';
  if (['xls', 'xlsx', 'ods', 'csv', 'numbers'].includes(ext)) return 'sheet';
  if (['ppt', 'pptx', 'odp', 'key'].includes(ext)) return 'slides';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('audio/') || mime.startsWith('video/')) return 'media';
  return 'other';
}

export function dashboard(s: Snapshot, now = new Date()) {
  const open = s.tasks.filter((t) => t.status !== 'done');
  return {
    next: open.sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999')),
    open: open.length,
    done: s.tasks.length - open.length,
    overdue: s.tasks.filter((t) => isOverdue(t, localDate(now))).length,
    upcoming: s.meetings
      .filter((m) => m.status === 'scheduled' && Date.parse(m.starts_at) + m.duration_minutes * 60000 >= now.getTime())
      .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at)),
  };
}

/**
 * Projects that are finished: they have tasks and every one of them is done.
 * They go to the archive by themselves, and come back by themselves when a task is reopened or added.
 */
export function archivedProjects(s: Pick<Snapshot, 'projects' | 'tasks'>): Set<string> {
  const open = new Set<string>();
  const has = new Set<string>();
  for (const t of s.tasks) {
    has.add(t.project_id);
    if (t.status !== 'done') open.add(t.project_id);
  }
  return new Set(s.projects.filter((p) => has.has(p.id) && !open.has(p.id)).map((p) => p.id));
}

export function progress(tasks: Task[]): number {
  return tasks.length ? Math.round((tasks.filter((t) => t.status === 'done').length / tasks.length) * 100) : 0;
}

export const memberName = (s: Pick<Snapshot, 'members'>, userId: string | null) =>
  s.members.find((m) => m.user_id === userId)?.full_name ?? 'Unassigned';

export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export const formatBytes = (n: number) =>
  n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(2)} GB`;

export function formatDuration(seconds: number) {
  const total = Math.floor(seconds);
  const two = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  return h ? `${h}:${two(m)}:${two(total % 60)}` : `${m}:${two(total % 60)}`;
}

/** A readable name for a downloaded recording, such as "weekly-sync-2026-12-05-1430.m4a". */
export function recordingFileName(title: string, createdAt: string, mime: string) {
  const d = new Date(createdAt);
  const slug = title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'recording';
  const type = /mp4|m4a|aac/.test(mime) ? 'm4a' : /mpeg|mp3/.test(mime) ? 'mp3' : /wav/.test(mime) ? 'wav' : /ogg/.test(mime) ? 'ogg' : 'webm';
  return `${slug}-${localDate(d)}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}.${type}`;
}

/** Plain-text minutes of meeting (MOM), ready to share or archive. */
export function minutesOfMeeting(s: Snapshot, meetingId: string): string {
  const m = s.meetings.find((x) => x.id === meetingId);
  if (!m) return '';
  const actions = s.tasks.filter((t) => t.meeting_id === meetingId);
  const recordings = s.recordings.filter((r) => r.meeting_id === meetingId);
  return [
    `MINUTES OF MEETING: ${m.title}`,
    `Date: ${formatDateTime(m.starts_at)} (${m.duration_minutes} min)`,
    `Location: ${m.location || 'Not set'}`,
    `Attendees: ${m.attendee_ids.map((id) => memberName(s, id)).join(', ') || 'None recorded'}`,
    '', 'AGENDA', m.agenda || 'None',
    '', 'DISCUSSION', m.minutes || 'None',
    '', 'DECISIONS', m.decisions || 'None',
    '', 'ACTION ITEMS',
    ...(actions.length
      ? actions.map((t) => `- ${t.title} (${memberName(s, t.assignee_id)}${t.due_date ? `, due ${t.due_date}` : ''}) [${statusLabel(t.status)}]`)
      : ['None']),
    '', 'RECORDINGS',
    ...(recordings.length
      ? recordings.map((r) => `- ${formatDateTime(r.created_at)}, ${formatDuration(r.duration_seconds)}, recorded by ${memberName(s, r.created_by)}`)
      : ['None']),
  ].join('\n');
}
