import { localDate } from './domain';
import type { Role, Snapshot, Task } from './types';

/** Fictional sample workspace used by the tests. */
export function seed(now = new Date()): Snapshot {
  const ws = 'demo-ws';
  const created_at = now.toISOString();
  const day = (offset: number) => localDate(new Date(now.getTime() + offset * 86400000));
  const at = (offset: number, hour: number) => { const d = new Date(now.getTime() + offset * 86400000); d.setHours(hour, 0, 0, 0); return d.toISOString(); };
  const member = (user_id: string, full_name: string, role: Role) =>
    ({ id: `m-${user_id}`, workspace_id: ws, user_id, role, full_name, email: `${user_id}@example.com` });
  const task = (number: number, title: string, status: Task['status'], extra: Partial<Task> = {}): Task => ({
    id: `t-${number}`, workspace_id: ws, project_id: 'p-1', sprint_id: status === 'backlog' ? null : 's-1', meeting_id: null,
    number, title, description: '', type: 'task', status, priority: 'medium', assignee_id: 'you', due_date: null, points: 3,
    position: number, created_at, ...extra,
  });
  return {
    workspace: { id: ws, name: 'Sample workspace', created_at },
    userId: 'you',
    members: [member('you', 'You', 'owner'), member('alex', 'Alex Rivera', 'member'), member('sam', 'Sam Okafor', 'member')],
    projects: [{ id: 'p-1', workspace_id: ws, key: 'FIELD', name: 'Field study', description: 'A sample research project.', created_at }],
    sprints: [{ id: 's-1', workspace_id: ws, project_id: 'p-1', name: 'Sprint 1', goal: 'Finish the interview protocol', starts_on: day(-5), ends_on: day(9), state: 'active', created_at }],
    tasks: [
      task(1, 'Draft interview protocol', 'in_progress', { type: 'story', priority: 'high', due_date: day(2), points: 5 }),
      task(2, 'Collect consent form template', 'done', { assignee_id: 'alex' }),
      task(3, 'Review related literature', 'todo', { due_date: day(-1) }),
      task(4, 'Pilot the survey with two participants', 'todo', { assignee_id: 'sam', due_date: day(6) }),
      task(5, 'Fix export column order', 'in_review', { type: 'bug', priority: 'urgent', assignee_id: 'alex' }),
      task(6, 'Plan the analysis approach', 'backlog', { type: 'epic', assignee_id: null, points: 8 }),
    ],
    comments: [{ id: 'c-1', workspace_id: ws, task_id: 't-1', author_id: 'alex', body: 'Section two could use a warm-up question.', created_at }],
    meetings: [
      { id: 'mt-1', workspace_id: ws, project_id: 'p-1', title: 'Weekly sync', starts_at: at(1, 10), duration_minutes: 45, location: 'Room 2', agenda: '1. Protocol draft\n2. Pilot schedule', minutes: '', decisions: '', status: 'scheduled', attendee_ids: ['you', 'alex', 'sam'], created_at },
      { id: 'mt-2', workspace_id: ws, project_id: 'p-1', title: 'Kickoff', starts_at: at(-6, 14), duration_minutes: 60, location: 'Online', agenda: 'Scope and roles', minutes: 'Agreed on the study scope and split the preparation work.', decisions: 'Run a pilot before recruiting.', status: 'held', attendee_ids: ['you', 'alex'], created_at },
    ],
    recordings: [],
    documents: [],
    pages: [],
    library_references: [{
      id: 'r-1', workspace_id: ws, project_id: 'p-1', type: 'article', title: 'A mathematical theory of communication', authors: ['Shannon, Claude E.'],
      year: 1948, venue: 'Bell System Technical Journal', volume: '27', issue: '3', pages: '379-423', doi: '10.1002/j.1538-7305.1948.tb01338.x', url: '',
      abstract: '', tags: ['theory'], notes: '', is_read: true, added_by: 'you', created_at,
    }],
  };
}
