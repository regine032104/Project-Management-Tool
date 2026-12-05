-- Written documents, fuller meeting details and files attached to tickets or meetings.
-- Only adds to the schema: existing rows and access rules are left as they are.

alter table public.meetings
  add column description text not null default '',
  add column organizer_id uuid references public.profiles (id) on delete set null,
  add column time_zone text,
  add column mode text not null default 'online' check (mode in ('online', 'in_person', 'hybrid')),
  add column video_link text not null default '',
  add column reminder_minutes integer not null default 0 check (reminder_minutes >= 0),
  add column absent_ids uuid[] not null default '{}',
  add column topics jsonb not null default '[]' check (jsonb_typeof(topics) = 'array'),
  add column transcript text not null default '',
  add column has_mom boolean not null default false,
  add column approved_at timestamptz,
  add column approved_by uuid references public.profiles (id) on delete set null;

alter table public.documents
  add column task_id uuid,
  add column meeting_id uuid,
  add foreign key (workspace_id, task_id) references public.tasks (workspace_id, id) on delete set null (task_id),
  add foreign key (workspace_id, meeting_id) references public.meetings (workspace_id, id) on delete set null (meeting_id);

create table public.pages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  project_id uuid,
  meeting_id uuid,
  task_id uuid,
  kind text not null default 'doc'
    check (kind in ('doc', 'note', 'proposal', 'report', 'project', 'ticket', 'task', 'agenda', 'meeting_notes', 'mom')),
  title text not null default 'Untitled' check (length(trim(title)) > 0),
  excerpt text not null default '',
  words integer not null default 0,
  versions jsonb not null default '[]' check (jsonb_typeof(versions) = 'array'),
  updated_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete set null (project_id),
  foreign key (workspace_id, meeting_id) references public.meetings (workspace_id, id) on delete cascade,
  foreign key (workspace_id, task_id) references public.tasks (workspace_id, id) on delete cascade
);

-- The text of a document or of one of its earlier versions, kept apart so that lists stay light.
create table public.page_bodies (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  id uuid not null,
  body text not null,
  primary key (workspace_id, id)
);

create index on public.pages (workspace_id, project_id);
create index on public.pages (workspace_id, meeting_id);
create index on public.pages (workspace_id, task_id);
create index on public.pages (created_by);
create index on public.documents (workspace_id, task_id);
create index on public.documents (workspace_id, meeting_id);
create index on public.meetings (organizer_id);
create index on public.meetings (approved_by);

create trigger pages_author before insert or update on public.pages for each row execute function private.stamp_author('created_by');

-- A deleted document takes its text and earlier versions with it, however it was deleted.
create function private.drop_page_bodies() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.page_bodies b
  where b.workspace_id = old.workspace_id
    and (b.id = old.id or b.id::text in (select v ->> 'id' from jsonb_array_elements(old.versions) v));
  return old;
end $$;
create trigger pages_bodies after delete on public.pages for each row execute function private.drop_page_bodies();

do $$
declare t text;
begin
  foreach t in array array['pages', 'page_bodies'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy "members read" on public.%I for select to authenticated using (private.is_member(workspace_id))', t);
    execute format('create policy "editors insert" on public.%I for insert to authenticated with check (private.can_edit(workspace_id))', t);
    execute format('create policy "editors update" on public.%I for update to authenticated using (private.can_edit(workspace_id)) with check (private.can_edit(workspace_id))', t);
    execute format('create policy "editors delete" on public.%I for delete to authenticated using (private.can_edit(workspace_id))', t);
  end loop;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.pages;
  end if;
end $$;
