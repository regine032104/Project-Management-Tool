-- Cohivra initial schema. Every workspace-owned row carries workspace_id and is protected by RLS.

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  email text not null default '',
  created_at timestamptz not null default now()
);

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  created_at timestamptz not null default now()
);

create table public.workspace_members (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member', 'viewer')),
  created_at timestamptz not null default now(),
  unique (workspace_id, user_id)
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  key text not null check (key ~ '^[A-Z][A-Z0-9]{1,9}$'),
  name text not null check (length(trim(name)) > 0),
  description text not null default '',
  next_task_number integer not null default 1,
  created_at timestamptz not null default now(),
  unique (workspace_id, key),
  unique (workspace_id, id)
);

-- Composite foreign keys below stop a row from pointing at another workspace's data.
create table public.sprints (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  project_id uuid not null,
  name text not null,
  goal text not null default '',
  starts_on date,
  ends_on date,
  state text not null default 'planned' check (state in ('planned', 'active', 'completed')),
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete cascade
);

create table public.meetings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  project_id uuid,
  title text not null check (length(trim(title)) > 0),
  starts_at timestamptz not null,
  duration_minutes integer not null default 30 check (duration_minutes between 1 and 1440),
  location text not null default '',
  agenda text not null default '',
  minutes text not null default '',
  decisions text not null default '',
  status text not null default 'scheduled' check (status in ('scheduled', 'held', 'cancelled')),
  attendee_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete set null (project_id)
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  project_id uuid not null,
  sprint_id uuid,
  meeting_id uuid,
  number integer not null default 0,
  title text not null check (length(trim(title)) > 0),
  description text not null default '',
  type text not null default 'task' check (type in ('epic', 'story', 'task', 'bug')),
  status text not null default 'todo' check (status in ('backlog', 'todo', 'in_progress', 'in_review', 'done')),
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high', 'urgent')),
  assignee_id uuid references public.profiles (id) on delete set null,
  due_date date,
  points integer check (points between 0 and 100),
  position double precision not null default 0,
  created_at timestamptz not null default now(),
  unique (project_id, number),
  unique (workspace_id, id),
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete cascade,
  foreign key (workspace_id, sprint_id) references public.sprints (workspace_id, id) on delete set null (sprint_id),
  foreign key (workspace_id, meeting_id) references public.meetings (workspace_id, id) on delete set null (meeting_id)
);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  task_id uuid not null,
  author_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body text not null check (length(trim(body)) > 0),
  created_at timestamptz not null default now(),
  foreign key (workspace_id, task_id) references public.tasks (workspace_id, id) on delete cascade
);

create table public.recordings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  meeting_id uuid not null,
  path text not null,
  mime text not null,
  duration_seconds integer not null default 0,
  size_bytes bigint not null default 0,
  created_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  check (starts_with(path, workspace_id::text || '/')),
  foreign key (workspace_id, meeting_id) references public.meetings (workspace_id, id) on delete cascade
);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  project_id uuid,
  name text not null,
  path text not null,
  mime text not null,
  size_bytes bigint not null default 0,
  version integer not null default 1,
  uploaded_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  check (starts_with(path, workspace_id::text || '/')),
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete set null (project_id)
);

create table public.library_references (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  project_id uuid,
  type text not null default 'article' check (type in ('article', 'book', 'conference', 'report', 'web')),
  title text not null check (length(trim(title)) > 0),
  authors text[] not null default '{}',
  year integer,
  venue text not null default '',
  volume text not null default '',
  issue text not null default '',
  pages text not null default '',
  doi text not null default '',
  url text not null default '',
  abstract text not null default '',
  tags text[] not null default '{}',
  notes text not null default '',
  is_read boolean not null default false,
  added_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete set null (project_id)
);

create index on public.workspace_members (user_id);
create index on public.sprints (workspace_id);
create index on public.meetings (workspace_id, starts_at);
create index on public.tasks (workspace_id, status);
create index on public.comments (task_id);
create index on public.recordings (meeting_id);
create index on public.documents (workspace_id);
create index on public.library_references (workspace_id);

-- Helpers live outside the exposed API schema.
create schema if not exists private;
grant usage on schema private to authenticated;

create function private.role_in(target uuid) returns text
language sql stable security definer set search_path = '' as $$
  select role from public.workspace_members where workspace_id = target and user_id = (select auth.uid())
$$;

create function private.is_member(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select private.role_in(target) is not null $$;

create function private.can_edit(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select coalesce(private.role_in(target) in ('owner', 'admin', 'member'), false) $$;

create function private.shares_workspace(other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members a join public.workspace_members b using (workspace_id)
    where a.user_id = (select auth.uid()) and b.user_id = other)
$$;

create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name, email)
  values (new.id, coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(new.email, '@', 1)), new.email);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function private.handle_new_user();

-- Issue numbers come from a per-project counter, so concurrent inserts cannot collide and numbers are never reused.
create function private.assign_task_number() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_edit(new.workspace_id) then
    raise exception 'You cannot add tasks to this workspace' using errcode = '42501';
  end if;
  update public.projects set next_task_number = next_task_number + 1
  where id = new.project_id and workspace_id = new.workspace_id
  returning next_task_number - 1 into new.number;
  if new.number is null then raise exception 'Unknown project'; end if;
  if new.position = 0 then new.position := new.number; end if;
  return new;
end $$;
create trigger tasks_number before insert on public.tasks for each row execute function private.assign_task_number();

create function private.check_assignee() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.assignee_id is not null and not exists (
    select 1 from public.workspace_members where workspace_id = new.workspace_id and user_id = new.assignee_id) then
    raise exception 'Assignee is not a member of this workspace';
  end if;
  return new;
end $$;
create trigger tasks_assignee before insert or update of assignee_id on public.tasks for each row execute function private.check_assignee();

-- Authorship and issue numbers are set by the database, so a client cannot forge or rewrite them.
create function private.stamp_author() returns trigger
language plpgsql set search_path = '' as $$
declare col text := tg_argv[0];
begin
  if tg_op = 'INSERT' then
    new := jsonb_populate_record(new, jsonb_build_object(col, auth.uid()));
  else
    new := jsonb_populate_record(new, jsonb_build_object(col, to_jsonb(old) -> col));
  end if;
  return new;
end $$;
create trigger recordings_author before insert or update on public.recordings for each row execute function private.stamp_author('created_by');
create trigger documents_author before insert or update on public.documents for each row execute function private.stamp_author('uploaded_by');
create trigger references_author before insert or update on public.library_references for each row execute function private.stamp_author('added_by');

create function private.keep_task_number() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.number := old.number;
  return new;
end $$;
create trigger tasks_keep_number before update on public.tasks for each row execute function private.keep_task_number();

create function public.create_workspace(workspace_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare created uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  insert into public.workspaces (name) values (trim(workspace_name)) returning id into created;
  insert into public.workspace_members (workspace_id, user_id, role) values (created, auth.uid(), 'owner');
  return created;
end $$;

create function public.add_member_by_email(target_workspace uuid, member_email text, member_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare caller text := private.role_in(target_workspace); target uuid;
begin
  if caller is null or caller not in ('owner', 'admin') then raise exception 'Only owners and admins can add members'; end if;
  if member_role not in ('admin', 'member', 'viewer') then raise exception 'Unknown role'; end if;
  if member_role = 'admin' and caller <> 'owner' then raise exception 'Only an owner can add admins'; end if;
  select id into target from public.profiles where lower(email) = lower(trim(member_email));
  if target is null then raise exception 'No Cohivra account uses that email yet'; end if;
  insert into public.workspace_members (workspace_id, user_id, role) values (target_workspace, target, member_role)
  on conflict (workspace_id, user_id) do nothing;
end $$;

revoke all on all tables in schema public from anon, authenticated;

alter table public.profiles enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;

create policy "read own and teammates" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or private.shares_workspace(id));
create policy "update own" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "members read" on public.workspaces for select to authenticated using (private.is_member(id));
create policy "admins rename" on public.workspaces for update to authenticated
  using (private.role_in(id) in ('owner', 'admin')) with check (private.role_in(id) in ('owner', 'admin'));
create policy "owners delete" on public.workspaces for delete to authenticated using (private.role_in(id) = 'owner');

create policy "members read" on public.workspace_members for select to authenticated using (private.is_member(workspace_id));
create policy "owners change roles" on public.workspace_members for update to authenticated
  using (private.role_in(workspace_id) = 'owner' and user_id <> (select auth.uid()))
  with check (private.role_in(workspace_id) = 'owner');
create policy "owners remove others, others leave" on public.workspace_members for delete to authenticated
  using ((private.role_in(workspace_id) = 'owner' and user_id <> (select auth.uid()))
      or (user_id = (select auth.uid()) and role <> 'owner'));

grant select on public.profiles, public.workspaces, public.workspace_members to authenticated;
grant update (full_name) on public.profiles to authenticated;
grant update (name) on public.workspaces to authenticated;
grant delete on public.workspaces, public.workspace_members to authenticated;
grant update (role) on public.workspace_members to authenticated;

do $$
declare t text;
begin
  foreach t in array array['projects', 'sprints', 'meetings', 'tasks', 'comments', 'recordings', 'documents', 'library_references'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy "members read" on public.%I for select to authenticated using (private.is_member(workspace_id))', t);
    if t <> 'comments' then
      execute format('create policy "editors insert" on public.%I for insert to authenticated with check (private.can_edit(workspace_id))', t);
      execute format('create policy "editors update" on public.%I for update to authenticated using (private.can_edit(workspace_id)) with check (private.can_edit(workspace_id))', t);
      execute format('create policy "editors delete" on public.%I for delete to authenticated using (private.can_edit(workspace_id))', t);
    end if;
  end loop;
end $$;

create policy "editors comment as themselves" on public.comments for insert to authenticated
  with check (private.can_edit(workspace_id) and author_id = (select auth.uid()));
create policy "authors edit" on public.comments for update to authenticated
  using (author_id = (select auth.uid()) and private.can_edit(workspace_id))
  with check (author_id = (select auth.uid()) and private.can_edit(workspace_id));
create policy "authors and admins delete" on public.comments for delete to authenticated
  using ((author_id = (select auth.uid()) and private.is_member(workspace_id)) or private.role_in(workspace_id) in ('owner', 'admin'));

revoke execute on function public.create_workspace(text), public.add_member_by_email(uuid, text, text) from public, anon;
grant execute on function public.create_workspace(text), public.add_member_by_email(uuid, text, text) to authenticated;

-- Private file storage. Object names start with the workspace id.
insert into storage.buckets (id, name, public, file_size_limit)
values ('documents', 'documents', false, 52428800), ('recordings', 'recordings', false, 52428800);

create function private.workspace_of(object_name text) returns uuid
language plpgsql immutable set search_path = '' as $$
begin
  return split_part(object_name, '/', 1)::uuid;
exception when invalid_text_representation then
  return null;
end $$;

create policy "cohivra members read files" on storage.objects for select to authenticated
  using (bucket_id in ('documents', 'recordings') and private.is_member(private.workspace_of(name)));
create policy "cohivra editors add files" on storage.objects for insert to authenticated
  with check (bucket_id in ('documents', 'recordings') and private.can_edit(private.workspace_of(name)));
create policy "cohivra editors delete files" on storage.objects for delete to authenticated
  using (bucket_id in ('documents', 'recordings') and private.can_edit(private.workspace_of(name)));

-- Live updates for web and mobile.
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['workspace_members', 'projects', 'sprints', 'meetings', 'tasks', 'comments', 'recordings', 'documents', 'library_references'] loop
      execute format('alter publication supabase_realtime add table public.%I', t);
    end loop;
  end if;
end $$;
