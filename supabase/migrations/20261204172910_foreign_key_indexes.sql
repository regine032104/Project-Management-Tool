-- Covering indexes for foreign keys, as recommended by the Supabase performance advisor.
create index on public.comments (author_id);
create index on public.comments (workspace_id, task_id);
create index on public.documents (uploaded_by);
create index on public.documents (workspace_id, project_id);
create index on public.library_references (added_by);
create index on public.library_references (workspace_id, project_id);
create index on public.meetings (workspace_id, project_id);
create index on public.recordings (created_by);
create index on public.recordings (workspace_id, meeting_id);
create index on public.sprints (workspace_id, project_id);
create index on public.tasks (assignee_id);
create index on public.tasks (workspace_id, meeting_id);
create index on public.tasks (workspace_id, project_id);
create index on public.tasks (workspace_id, sprint_id);
