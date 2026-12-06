import { DUPLICATE_PROJECT_NAME, projectNameKey, projectNameTaken } from './domain';
import { createLocalNotifications } from './localNotifications';
import { deviceZone, isLate } from './notifications';
import { safeFileName, uuid, type CohivraStore } from './store';
import type { Page, Project, Snapshot, TableName, Task, TaskStatus } from './types';

export interface KeyValue { getItem(key: string): string | null | Promise<string | null>; setItem(key: string, value: string): void | Promise<void>; removeItem(key: string): unknown }
/** Where uploaded files and recordings live on this device. */
export interface LocalFiles {
  save(path: string, data: Blob | ArrayBuffer, localUri?: string): Promise<void>;
  url(path: string): Promise<string | null>;
  delete(path: string): Promise<void>;
}
export interface LocalOptions {
  storage: KeyValue;
  files: LocalFiles;
  initial?: () => Snapshot;
  /** Serialises writes across browser tabs. */
  lock?: <T>(work: () => Promise<T>) => Promise<T>;
  /** Tells other tabs that something changed, and listens for them. */
  channel?: { announce(): void; listen(onChange: () => void): () => void };
}

export const LOCAL_KEY = 'cohivra.local.v1';
export const bodyKey = (id: string) => `cohivra.body.${id}`;

export function emptyWorkspace(now = new Date()): Snapshot {
  const created_at = now.toISOString();
  return {
    workspace: { id: 'local', name: 'My workspace', created_at },
    userId: 'me',
    members: [{ id: 'm-me', workspace_id: 'local', user_id: 'me', role: 'owner', full_name: 'Me', email: '' }],
    projects: [], sprints: [], tasks: [], comments: [], meetings: [], recordings: [], documents: [], library_references: [], pages: [],
  };
}

/** The personal store: no account, everything is kept on this device. */
export function createLocalStore({ storage, files, initial = emptyWorkspace, lock = (work) => work(), channel }: LocalOptions): CohivraStore {
  let queue: Promise<unknown> = Promise.resolve();

  async function read(): Promise<Snapshot> {
    const saved = await storage.getItem(LOCAL_KEY);
    if (!saved) return initial();
    // Unreadable data is reported rather than replaced, so nothing is lost by accident.
    let parsed: Snapshot;
    try { parsed = JSON.parse(saved) as Snapshot; } catch { throw new Error('Your saved data could not be read. Restore a backup before making changes.'); }
    // Data saved before documents existed has no list for them.
    parsed.pages ??= [];
    return parsed;
  }
  function change<T>(work: (s: Snapshot) => T | Promise<T>): Promise<T> {
    const run = queue.then(() => lock(async () => {
      const s = await read();
      const result = await work(s);
      await storage.setItem(LOCAL_KEY, JSON.stringify(s));
      channel?.announce();
      return result;
    }));
    queue = run.catch(() => {});
    return run;
  }
  const rows = (s: Snapshot, table: TableName) => s[table] as unknown as Record<string, unknown>[];

  /** Same rule as the server: handing a task in (In review or Done) records when, and whether that was after the deadline. */
  function trackSubmission(s: Snapshot, row: Record<string, unknown>, before: TaskStatus) {
    const after = row.status as TaskStatus;
    if (after === before) return;
    const handedIn = (x: TaskStatus) => x === 'in_review' || x === 'done';
    if (handedIn(after) && !handedIn(before)) {
      const at = Date.now();
      row.submitted_at = new Date(at).toISOString();
      row.submitted_late = isLate((row.due_date as string | null) ?? null, at, s.workspace.time_zone ?? deviceZone());
    } else if (!handedIn(after)) {
      row.submitted_at = null;
      row.submitted_late = null;
    }
  }

  function allocateTicket(s: Snapshot, projectId: unknown) {
    const project = s.projects.find((p) => p.id === projectId);
    if (!project) throw new Error('That project no longer exists.');
    const siblings = s.tasks.filter((ticket) => ticket.project_id === project.id);
    const number = Math.max(project.next_task_number ?? 1, Math.max(0, ...siblings.map((ticket) => ticket.number)) + 1);
    project.next_task_number = number + 1;
    return { number, position: Math.max(0, ...siblings.map((ticket) => ticket.position)) + 1 };
  }

  const notifications = createLocalNotifications({ storage, read: () => queue.then(read), lock, channel });

  return {
    mode: 'local',
    notifications,
    load: () => queue.then(read),
    insert: (table, row) => change((s) => {
      const full: Record<string, unknown> = { id: uuid(), workspace_id: s.workspace.id, created_at: new Date().toISOString(), ...defaults(table, s), ...row };
      if (table === 'projects' && typeof full.name === 'string' && projectNameTaken(s.projects, full.name)) {
        throw new Error(DUPLICATE_PROJECT_NAME);
      }
      if (table === 'tasks') {
        const { number, position } = allocateTicket(s, full.project_id);
        full.number = number;
        full.position = (row as Partial<Task>).position ?? position;
      }
      if ((table === 'pages' || table === 'documents') && full.task_id) {
        const task = s.tasks.find((ticket) => ticket.id === full.task_id);
        if (!task) throw new Error('That ticket no longer exists.');
        full.project_id = task.project_id;
      }
      rows(s, table).push(full);
      return full as never;
    }),
    update: (table, id, patch) => change((s) => {
      const row = rows(s, table).find((r) => r.id === id);
      if (!row) throw new Error('That item no longer exists.');
      if (table === 'projects') {
        const name = (patch as Partial<Project>).name;
        const previous = typeof row.name === 'string' ? projectNameKey(row.name) : null;
        if (typeof name === 'string' && projectNameKey(name) !== previous && projectNameTaken(s.projects, name)) {
          throw new Error(DUPLICATE_PROJECT_NAME);
        }
      }
      if (table === 'tasks') {
        const projectId = (patch as Partial<Task>).project_id;
        if (projectId !== undefined && projectId !== row.project_id) {
          const order = allocateTicket(s, projectId);
          const before = row.status as TaskStatus;
          Object.assign(row, patch, order, { sprint_id: null });
          trackSubmission(s, row, before);
          for (const item of [...s.pages, ...s.documents]) {
            if (item.task_id === id) item.project_id = projectId;
          }
          return;
        }
      }
      const before = row.status as TaskStatus;
      Object.assign(row, patch);
      if (table === 'tasks') trackSubmission(s, row, before);
    }),
    async remove(table, id) {
      const orphaned = await change((s) => {
        const gone: string[] = [];
        const bodies: string[] = [];
        const dropPages = (match: (p: Page) => boolean) => {
          for (const page of s.pages.filter(match)) bodies.push(page.id, ...page.versions.map((v) => v.id));
          s.pages = s.pages.filter((p) => !match(p));
        };
        if (table === 'pages') dropPages((p) => p.id === id);
        if (table === 'recordings' || table === 'documents') gone.push(...s[table].filter((r) => r.id === id).map((r) => r.path));
        if (table === 'projects') {
          const tasks = new Set(s.tasks.filter((t) => t.project_id === id).map((t) => t.id));
          s.tasks = s.tasks.filter((t) => !tasks.has(t.id));
          dropPages((p) => !!p.task_id && tasks.has(p.task_id));
          s.documents.forEach((d) => { if (d.task_id && tasks.has(d.task_id)) d.task_id = null; });
          s.pages.forEach((p) => { if (p.project_id === id) p.project_id = null; });
          s.comments = s.comments.filter((c) => !tasks.has(c.task_id));
          s.sprints = s.sprints.filter((x) => x.project_id !== id);
          for (const list of [s.meetings, s.documents, s.library_references]) list.forEach((x) => { if (x.project_id === id) x.project_id = null; });
        }
        if (table === 'tasks') {
          s.comments = s.comments.filter((c) => c.task_id !== id);
          dropPages((p) => p.task_id === id);
          s.documents.forEach((d) => { if (d.task_id === id) d.task_id = null; });
        }
        if (table === 'meetings') {
          gone.push(...s.recordings.filter((r) => r.meeting_id === id).map((r) => r.path));
          s.recordings = s.recordings.filter((r) => r.meeting_id !== id);
          s.tasks.forEach((t) => { if (t.meeting_id === id) t.meeting_id = null; });
          dropPages((p) => p.meeting_id === id);
          s.documents.forEach((d) => { if (d.meeting_id === id) d.meeting_id = null; });
        }
        (s as unknown as Record<string, unknown>)[table] = rows(s, table).filter((r) => r.id !== id);
        return { gone, bodies };
      });
      for (const path of orphaned.gone) await files.delete(path);
      for (const body of orphaned.bodies) await storage.removeItem(bodyKey(body));
    },
    async upload(_bucket, filename, data, _mime, localUri) {
      const path = `local/${uuid()}-${safeFileName(filename)}`;
      await files.save(path, data, localUri);
      return path;
    },
    fileUrl: (_bucket, path) => files.url(path),
    readBody: async (id) => (await storage.getItem(bodyKey(id))) ?? null,
    writeBody: async (id, body) => { await storage.setItem(bodyKey(id), body); channel?.announce(); },
    removeBody: async (id) => { await storage.removeItem(bodyKey(id)); },
    addMember: (email, role, name) => change((s) => {
      s.members.push({ id: uuid(), workspace_id: s.workspace.id, user_id: uuid(), role, full_name: name.trim() || email, email });
    }),
    subscribe: (onChange) => channel?.listen(onChange) ?? (() => {}),
  };
}

/** Mirrors the column defaults in the database schema. */
function defaults(table: TableName, s: Snapshot): Record<string, unknown> {
  const map: Record<TableName, Record<string, unknown>> = {
    projects: { description: '', status: null, due_date: null },
    sprints: { goal: '', starts_on: null, ends_on: null, state: 'planned' },
    tasks: { sprint_id: null, meeting_id: null, description: '', type: 'task', status: 'todo', priority: 'medium', assignee_id: null, due_date: null, points: null },
    comments: { author_id: s.userId },
    meetings: { project_id: null, duration_minutes: 30, location: '', agenda: '', minutes: '', decisions: '', status: 'scheduled', attendee_ids: [] },
    recordings: { duration_seconds: 0, size_bytes: 0, created_by: s.userId },
    documents: { project_id: null, version: 1, size_bytes: 0, uploaded_by: s.userId },
    library_references: { project_id: null, type: 'article', authors: [], year: null, venue: '', volume: '', issue: '', pages: '', doi: '', url: '', abstract: '', tags: [], notes: '', is_read: false, added_by: s.userId },
    pages: { project_id: null, meeting_id: null, task_id: null, kind: 'doc', title: 'Untitled', excerpt: '', words: 0, versions: [], updated_at: new Date().toISOString(), created_by: s.userId },
  };
  return map[table];
}
