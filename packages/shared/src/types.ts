export type Role = 'owner' | 'admin' | 'member' | 'viewer';
export type TaskStatus = 'backlog' | 'todo' | 'in_progress' | 'in_review' | 'done';
export type TaskType = 'epic' | 'story' | 'task' | 'bug';
export type Priority = 'low' | 'medium' | 'high' | 'urgent';
export type SprintState = 'planned' | 'active' | 'completed';
export type MeetingStatus = 'scheduled' | 'held' | 'cancelled';
export type ReferenceType = 'article' | 'book' | 'conference' | 'report' | 'web';

export interface Workspace { id: string; name: string; created_at: string; /** IANA name, for example Asia/Manila. Deadlines and reminders are read in it. */ time_zone?: string }
/** Someone invited by email who has not signed up yet. They join when they do. */
export interface Invite { email: string; role: Role; created_at: string; token?: string; expires_at?: string; revoked_at?: string | null; accepted_at?: string | null }
export interface Member { id: string; workspace_id: string; user_id: string; role: Role; full_name: string; email: string }
export interface Project { id: string; workspace_id: string; key: string; name: string; description: string; created_at: string; next_task_number?: number }
export interface Sprint { id: string; workspace_id: string; project_id: string; name: string; goal: string; starts_on: string | null; ends_on: string | null; state: SprintState; created_at: string }
export interface Task {
  id: string; workspace_id: string; project_id: string; sprint_id: string | null; meeting_id: string | null;
  number: number; title: string; description: string; type: TaskType; status: TaskStatus; priority: Priority;
  assignee_id: string | null; due_date: string | null; points: number | null; position: number; created_at: string;
  /** When work is meant to begin. A task with no start time is never reported as late to start. */
  start_at?: string | null;
  /** Set by the server when the task first moves to In review or Done. */
  submitted_at?: string | null; submitted_late?: boolean | null;
}
export interface Comment { id: string; workspace_id: string; task_id: string; author_id: string; body: string; created_at: string }
export interface Meeting {
  id: string; workspace_id: string; project_id: string | null; title: string; starts_at: string; duration_minutes: number;
  location: string; agenda: string; minutes: string; decisions: string; status: MeetingStatus; attendee_ids: string[]; created_at: string;
  // Added with documents; older meetings simply lack them.
  description?: string; organizer_id?: string | null; time_zone?: string; mode?: MeetingMode; video_link?: string; reminder_minutes?: number;
  absent_ids?: string[]; topics?: AgendaTopic[]; transcript?: string; has_mom?: boolean; approved_at?: string | null; approved_by?: string | null;
}
export type MeetingMode = 'online' | 'in_person' | 'hybrid';
export interface AgendaTopic { id: string; title: string; leader_id: string | null; minutes: number }
export type PageKind = 'doc' | 'note' | 'proposal' | 'report' | 'project' | 'ticket' | 'task' | 'agenda' | 'meeting_notes' | 'mom';
export interface PageVersion { id: string; saved_at: string; words: number }
/** A document written inside Cohivra. Its body is stored apart from this record, so lists stay light. */
export interface Page {
  id: string; workspace_id: string; project_id: string | null; meeting_id: string | null; task_id: string | null;
  kind: PageKind; title: string; excerpt: string; words: number; versions: PageVersion[]; updated_at: string; created_by: string; created_at: string;
}
export interface Recording { id: string; workspace_id: string; meeting_id: string; path: string; mime: string; duration_seconds: number; size_bytes: number; created_by: string; created_at: string }
export interface DocumentFile { id: string; workspace_id: string; project_id: string | null; name: string; path: string; mime: string; size_bytes: number; version: number; uploaded_by: string; created_at: string; task_id?: string | null; meeting_id?: string | null }
export interface Reference {
  id: string; workspace_id: string; project_id: string | null; type: ReferenceType; title: string; authors: string[];
  year: number | null; venue: string; volume: string; issue: string; pages: string; doi: string; url: string;
  abstract: string; tags: string[]; notes: string; is_read: boolean; added_by: string; created_at: string;
}

export interface Tables {
  projects: Project; sprints: Sprint; tasks: Task; comments: Comment; meetings: Meeting;
  recordings: Recording; documents: DocumentFile; library_references: Reference; pages: Page;
}
export type TableName = keyof Tables;
export type Snapshot = { workspace: Workspace; userId: string; members: Member[] } & { [K in TableName]: Tables[K][] };
export type Bucket = 'documents' | 'recordings';
