import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLocalStore, DEFAULT_PREFS, deadlineOf, dueReminders, isLate, isStaleReminder, submissionResult, targetExists, timeAgo, unreadCount, type CohivraStore, type Meeting, type Snapshot, type Task } from '../src/index';

const MANILA = 'Asia/Manila';
const at = (iso: string) => new Date(iso);

function device() {
  const saved = new Map<string, string>();
  const store = createLocalStore({
    storage: { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => void saved.set(k, v), removeItem: (k) => void saved.delete(k) },
    files: { save: async () => {}, url: async () => null, delete: async () => {} },
    initial: blank,
  });
  return { store, saved };
}
function blank(): Snapshot {
  return {
    workspace: { id: 'local', name: 'Mine', created_at: '2026-12-01T00:00:00Z', time_zone: MANILA }, userId: 'me',
    members: [{ id: 'm', workspace_id: 'local', user_id: 'me', role: 'owner', full_name: 'Me', email: '' }],
    projects: [], sprints: [], tasks: [], comments: [], meetings: [], recordings: [], documents: [], library_references: [], pages: [],
  };
}
async function setup(store: CohivraStore) {
  const project = await store.insert('projects', { key: 'LAB', name: 'Lab' });
  const task = (fields: Partial<Task>) => store.insert('tasks', { project_id: project.id, title: 'A task', ...fields });
  const meeting = (fields: Partial<Meeting>) => store.insert('meetings', { title: 'Sync', starts_at: '2026-12-12T02:00:00Z', ...fields });
  return { project, task, meeting };
}
const kinds = async (store: CohivraStore, kind: string) => (await store.notifications.list()).filter((n) => n.kind === kind);

test('a date-only deadline ends with that day in the workspace time zone', () => {
  assert.equal(new Date(deadlineOf('2026-12-10', MANILA)).toISOString(), '2026-12-10T16:00:00.000Z');
  assert.equal(new Date(deadlineOf('2026-12-10', 'America/New_York')).toISOString(), '2026-12-11T05:00:00.000Z');
  assert.equal(new Date(deadlineOf('2026-03-07', 'America/New_York')).toISOString(), '2026-03-08T05:00:00.000Z', 'the day before the clocks change');
  assert.equal(new Date(deadlineOf('2026-03-08', 'America/New_York')).toISOString(), '2026-03-09T04:00:00.000Z', 'the clocks changed that day');
  assert.equal(new Date(deadlineOf('2026-12-10', 'Not/AZone')).toISOString(), '2026-12-11T00:00:00.000Z', 'an unknown zone falls back to UTC');
  assert.equal(isLate('2026-12-10', Date.parse('2026-12-10T15:59:59Z'), MANILA), false);
  assert.equal(isLate('2026-12-10', Date.parse('2026-12-10T16:00:00Z'), MANILA), true);
  assert.equal(isLate(null, Date.now(), MANILA), false);
});

test('due soon sends the nearest time that has passed, once, and overdue comes after the deadline', async () => {
  const { store } = device();
  const { task } = await setup(store);
  const t = await task({ title: 'Report', due_date: '2026-12-10', status: 'in_progress' });
  const sync = (iso: string) => store.notifications.sync!(at(iso));
  await sync('2026-12-09T15:00:00Z'); // 25 hours before
  assert.equal((await kinds(store, 'due_soon')).length, 0);
  await sync('2026-12-09T16:30:00Z');
  await sync('2026-12-09T16:30:00Z');
  assert.equal((await kinds(store, 'due_soon')).length, 1, 'one reminder however often it runs');
  await sync('2026-12-10T15:30:00Z');
  const due = await kinds(store, 'due_soon');
  assert.equal(due.length, 2);
  assert.match(due[0]!.title, /30 minutes/);
  assert.equal(due[0]!.link, `/tasks/${t.id}`);
  await sync('2026-12-10T16:00:01Z');
  assert.equal((await kinds(store, 'overdue')).length, 1);
  await sync('2026-12-14T00:00:00Z');
  assert.equal((await kinds(store, 'overdue')).length, 1, 'no repeats unless switched on');
  await store.notifications.savePrefs({ ...DEFAULT_PREFS, overdue_repeat_hours: 24 });
  await sync('2026-12-12T00:00:00Z');
  assert.equal((await kinds(store, 'overdue')).length, 2);
});

test('finishing, moving or submitting a task takes its unread reminders back; read ones stay', async () => {
  const { store } = device();
  const { task } = await setup(store);
  const a = await task({ title: 'A', due_date: '2026-12-10', status: 'in_progress' });
  const b = await task({ title: 'B', due_date: '2026-12-10', status: 'in_progress' });
  await store.notifications.sync!(at('2026-12-10T15:00:00Z'));
  const unread = await store.notifications.list();
  assert.equal(unread.filter((n) => n.kind === 'due_soon').length, 2);
  await store.notifications.markRead([unread.find((n) => n.task_id === b.id && n.kind === 'due_soon')!.id]);
  await store.update('tasks', a.id, { status: 'done' });
  await store.update('tasks', b.id, { status: 'in_review' });
  await store.notifications.sync!(at('2026-12-10T15:05:00Z'));
  const after = (await store.notifications.list()).filter((n) => n.kind === 'due_soon');
  assert.deepEqual(after.map((n) => n.task_id), [b.id], 'A\'s unread reminder is gone; B\'s read one is history');
  await store.notifications.sync!(at('2026-12-11T01:00:00Z'));
  assert.equal((await kinds(store, 'overdue')).length, 0, 'submitted work is not overdue');
  // A new deadline replaces the old reminder for good.
  const c = await task({ title: 'C', due_date: '2026-12-20', status: 'todo' });
  await store.notifications.sync!(at('2026-12-20T15:00:00Z'));
  assert.ok((await kinds(store, 'due_soon')).some((n) => n.task_id === c.id));
  await store.update('tasks', c.id, { due_date: '2026-12-30' });
  await store.notifications.sync!(at('2026-12-20T15:10:00Z'));
  assert.ok(!(await kinds(store, 'due_soon')).some((n) => n.task_id === c.id));
});

test('late submission is recorded from the saved time, and is separate from overdue', async () => {
  const { store } = device();
  const { task } = await setup(store);
  const late = await task({ title: 'Late', due_date: '2020-01-01', status: 'in_progress' });
  const early = await task({ title: 'Early', due_date: '2099-01-01', status: 'in_progress' });
  await store.update('tasks', late.id, { status: 'in_review' });
  await store.update('tasks', early.id, { status: 'in_review' });
  const data = await store.load();
  const l = data.tasks.find((t) => t.id === late.id)!;
  const e = data.tasks.find((t) => t.id === early.id)!;
  assert.equal(l.submitted_late, true);
  assert.equal(e.submitted_late, false);
  assert.equal(submissionResult(l, MANILA)!.title, 'Submitted late');
  assert.match(submissionResult(l, MANILA)!.detail, /after the deadline/);
  assert.equal(submissionResult(e, MANILA)!.title, 'Submitted on time');
  await store.notifications.sync!(new Date());
  assert.equal((await kinds(store, 'overdue')).length, 0);
  assert.equal((await kinds(store, 'submission_result')).length, 2, 'the person who handed in sees the result');
  await store.update('tasks', late.id, { status: 'in_progress' });
  assert.equal((await store.load()).tasks.find((t) => t.id === late.id)!.submitted_at, null, 'back to work clears the submission');
});

test('not started needs a start time or a deadline, and a new task with neither is never reported', async () => {
  const { store } = device();
  const { task } = await setup(store);
  const scheduled = await task({ title: 'Scheduled', start_at: '2026-12-09T01:00:00Z' });
  const bare = await task({ title: 'No dates' });
  const distant = await task({ title: 'Far', due_date: '2099-01-01' });
  const parked = await task({ title: 'Parked', due_date: '2026-12-10', status: 'backlog' });
  await store.notifications.sync!(at('2026-12-09T00:59:00Z'));
  assert.equal((await kinds(store, 'not_started')).length, 0);
  await store.notifications.sync!(at('2026-12-09T01:01:00Z'));
  await store.notifications.sync!(at('2026-12-09T09:00:00Z'));
  const n = await kinds(store, 'not_started');
  assert.deepEqual(n.map((x) => x.task_id), [scheduled.id]);
  assert.ok(![bare.id, distant.id, parked.id].some((id) => n.some((x) => x.task_id === id)));
  // With no start time, a To do task gets one warning inside its window before the deadline.
  const bound = await task({ title: 'Bound', due_date: '2026-12-20' });
  await store.notifications.sync!(at('2026-12-18T15:00:00Z')); // 49 hours before the Manila deadline
  assert.ok(!(await kinds(store, 'not_started')).some((x) => x.task_id === bound.id));
  await store.notifications.sync!(at('2026-12-19T15:00:00Z'));
  assert.ok((await kinds(store, 'not_started')).some((x) => x.task_id === bound.id));
  await store.notifications.savePrefs({ ...DEFAULT_PREFS, unstarted_hours: 0 });
  const other = await task({ title: 'Switched off', due_date: '2026-12-22' });
  await store.notifications.sync!(at('2026-12-22T10:00:00Z'));
  assert.ok(!(await kinds(store, 'not_started')).some((x) => x.task_id === other.id));
});

test('meeting reminders: 24 hours, 15 minutes and the start; rescheduling replaces them; cancelling stops them', async () => {
  const { store } = device();
  const { meeting } = await setup(store);
  const m = await meeting({ title: 'Design critique', starts_at: '2026-12-12T02:00:00Z', duration_minutes: 60, video_link: 'https://meet.example.com/x' });
  const sync = (iso: string) => store.notifications.sync!(at(iso));
  await sync('2026-12-11T01:00:00Z');
  assert.equal((await kinds(store, 'meeting_reminder')).length, 0);
  await sync('2026-12-11T02:30:00Z');
  await sync('2026-12-12T01:50:00Z');
  await sync('2026-12-12T02:00:30Z');
  await sync('2026-12-12T02:00:40Z');
  const list = await kinds(store, 'meeting_reminder');
  assert.equal(list.length, 3);
  assert.equal(list[0]!.title, 'Starting now');
  assert.equal(list[0]!.data.join_url, 'https://meet.example.com/x');
  assert.equal(list[0]!.link, `/meetings/${m.id}`);
  await sync('2026-12-12T04:00:00Z');
  assert.equal((await kinds(store, 'meeting_reminder')).length, 3, 'nothing after it ends');
  await store.update('meetings', m.id, { starts_at: '2026-12-14T02:00:00Z' });
  await sync('2026-12-13T02:30:00Z');
  const moved = await kinds(store, 'meeting_reminder');
  assert.equal(moved.length, 1, 'unread reminders for the old time are gone; one is made for the new time');
  await store.update('meetings', m.id, { status: 'cancelled' });
  await sync('2026-12-14T01:50:00Z');
  assert.equal((await kinds(store, 'meeting_reminder')).length, 0);
});

test('read status is kept, unread counts follow it, and muted kinds are not made', async () => {
  const { store, saved } = device();
  const { task } = await setup(store);
  await task({ title: 'One', due_date: '2026-12-10', status: 'todo' });
  await task({ title: 'Two', due_date: '2026-12-10', status: 'todo' });
  await store.notifications.sync!(at('2026-12-10T15:00:00Z'));
  let list = await store.notifications.list();
  assert.ok(unreadCount(list) >= 2);
  await store.notifications.markRead([list[0]!.id]);
  list = await store.notifications.list();
  assert.equal(list.filter((n) => n.read_at).length, 1);
  // Another tab or a reload reads the same saved state.
  const again = createLocalStore({ storage: { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => void saved.set(k, v), removeItem: (k) => void saved.delete(k) }, files: { save: async () => {}, url: async () => null, delete: async () => {} } });
  assert.equal(unreadCount(await again.notifications.list()), unreadCount(list));
  await store.notifications.markAllRead();
  assert.equal(unreadCount(await store.notifications.list()), 0);
  await store.notifications.savePrefs({ ...DEFAULT_PREFS, muted_kinds: ['overdue'] });
  await store.notifications.sync!(at('2026-12-12T00:00:00Z'));
  assert.equal((await kinds(store, 'overdue')).length, 0);
});

test('only tasks that are mine or nobody\'s get reminders on a device; opening checks the record is still there', () => {
  const s = blank();
  const base: Task = { id: 't', workspace_id: 'local', project_id: 'p', sprint_id: null, meeting_id: null, number: 1, title: 'X', description: '', type: 'task', status: 'todo', priority: 'medium', assignee_id: null, due_date: '2026-12-10', points: null, position: 1, created_at: '' };
  const options = { zone: MANILA, me: 'me', now: Date.parse('2026-12-10T15:00:00Z') };
  const make = (assignee: string | null) => dueReminders({ tasks: [{ ...base, assignee_id: assignee }], meetings: [] }, DEFAULT_PREFS, options);
  assert.ok(make(null).length > 0);
  assert.ok(make('me').length > 0);
  assert.equal(make('someone-else').length, 0);
  const note = { task_id: 'gone', meeting_id: null, kind: 'due_soon' as const };
  assert.equal(targetExists(note, { tasks: [base], meetings: [] }), false);
  assert.equal(isStaleReminder({ kind: 'due_soon', dedupe_key: 'due:t:2026-12-10:1', read_at: null }, { tasks: [{ ...base, due_date: '2026-12-11' }], meetings: [] }, 'me'), true);
  assert.equal(isStaleReminder({ kind: 'due_soon', dedupe_key: 'due:t:2026-12-10:1', read_at: null }, { tasks: [base], meetings: [] }, 'me'), false);
  assert.equal(s.members.length, 1);
});

test('times are shown the way people say them', () => {
  const now = Date.parse('2026-12-06T12:00:00Z');
  assert.equal(timeAgo('2026-12-06T11:59:40Z', now), 'just now');
  assert.equal(timeAgo('2026-12-06T11:30:00Z', now), '30 min ago');
  assert.equal(timeAgo('2026-12-06T09:00:00Z', now), '3 h ago');
  assert.equal(timeAgo('2026-12-05T09:00:00Z', now), 'Yesterday');
});
