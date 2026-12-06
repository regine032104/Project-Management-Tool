-- Notifications, scheduled reminders, invitation links and Gmail-only Google sign-in.
-- Adds to the schema. Existing rows, tables and access rules keep working.

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Time zone, task start time and submissions
-- ---------------------------------------------------------------------------------------------------------------

-- Every deadline is read in the workspace's time zone. A date-only deadline ends at the end of that day.
alter table public.workspaces add column time_zone text not null default 'UTC';
grant update (name, time_zone) on public.workspaces to authenticated;

alter table public.tasks
  add column start_at timestamptz,
  add column submitted_at timestamptz,
  add column submitted_late boolean;

-- The moment a task is due: the end of its due date (midnight that starts the next day) in the workspace time zone.
create function private.deadline_of(due date, target uuid) returns timestamptz
language plpgsql stable security definer set search_path = '' as $$
declare zone text;
begin
  if due is null then return null; end if;
  select time_zone into zone from public.workspaces where id = target;
  begin
    return ((due + 1)::timestamp) at time zone coalesce(zone, 'UTC');
  exception when others then
    return ((due + 1)::timestamp) at time zone 'UTC';
  end;
end $$;

-- A task is submitted when it first moves to In review or Done. Lateness is decided by the server clock against the
-- deadline, so it cannot be forged. Moving the task back to earlier work clears the submission.
create function private.track_submission() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.submitted_at := null;
    new.submitted_late := null;
    return new;
  end if;
  new.submitted_at := old.submitted_at;
  new.submitted_late := old.submitted_late;
  if new.status is distinct from old.status then
    if new.status in ('in_review', 'done') and old.status not in ('in_review', 'done') then
      new.submitted_at := now();
      new.submitted_late := new.due_date is not null and now() >= private.deadline_of(new.due_date, new.workspace_id);
    elsif new.status not in ('in_review', 'done') then
      new.submitted_at := null;
      new.submitted_late := null;
    end if;
  end if;
  return new;
end $$;
create trigger tasks_submission before insert or update on public.tasks for each row execute function private.track_submission();

-- ---------------------------------------------------------------------------------------------------------------
-- 2. Notifications and each person's settings
-- ---------------------------------------------------------------------------------------------------------------

create table public.notification_prefs (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  -- Hours before a deadline. The nearest one that has passed is the one sent.
  due_soon_hours integer[] not null default '{24,1}',
  -- Hours before the deadline to warn about a task with no start time that is still To do. 0 switches it off.
  unstarted_hours integer not null default 48 check (unstarted_hours >= 0),
  -- 0 sends the overdue alert once. Any other number repeats it that many hours apart.
  overdue_repeat_hours integer not null default 0 check (overdue_repeat_hours >= 0),
  -- Minutes before a meeting starts. 0 is the start itself.
  meeting_minutes integer[] not null default '{1440,15,0}',
  -- Kinds of notification this person does not want.
  muted_kinds text[] not null default '{}'
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  kind text not null check (kind in (
    'task_assigned', 'task_unassigned', 'task_rescheduled', 'task_status', 'task_submitted', 'task_late_submission',
    'submission_result', 'task_completed', 'task_approved', 'task_changes_requested', 'task_comment', 'mention',
    'due_soon', 'overdue', 'not_started',
    'meeting_invited', 'meeting_changed', 'meeting_cancelled', 'meeting_reminder', 'minutes_approved',
    'workspace_invite', 'invite_accepted', 'member_joined', 'role_changed')),
  title text not null,
  body text not null default '',
  task_id uuid,
  meeting_id uuid,
  project_id uuid,
  -- Where it opens inside the app. Opening it checks the person's access again.
  link text not null default '/',
  -- Extra details, for example the meeting's join link.
  data jsonb not null default '{}',
  -- The same event for the same person is only ever stored once.
  dedupe_key text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique (recipient_id, dedupe_key),
  foreign key (workspace_id, task_id) references public.tasks (workspace_id, id) on delete cascade,
  foreign key (workspace_id, meeting_id) references public.meetings (workspace_id, id) on delete cascade,
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete cascade
);
create index on public.notifications (recipient_id, created_at desc);
create index on public.notifications (recipient_id) where read_at is null;
create index on public.notifications (workspace_id);
create index on public.notifications (task_id);
create index on public.notifications (meeting_id);
create index on public.notifications (project_id);
create index on public.notifications (actor_id);

alter table public.notification_prefs enable row level security;
alter table public.notifications enable row level security;
revoke all on public.notification_prefs, public.notifications from anon, authenticated;
grant select, insert, update on public.notification_prefs to authenticated;
grant select on public.notifications to authenticated;

create policy "own settings" on public.notification_prefs for select to authenticated using (user_id = (select auth.uid()));
create policy "add own settings" on public.notification_prefs for insert to authenticated with check (user_id = (select auth.uid()));
create policy "change own settings" on public.notification_prefs for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Only the person it is for can read it, and only while they still belong to the workspace
-- (an invitation is the one exception, because the person is not a member yet).
create policy "read own" on public.notifications for select to authenticated
  using (recipient_id = (select auth.uid()) and (private.is_member(workspace_id) or kind = 'workspace_invite'));

-- Read status is changed here, with the server's clock. Nobody writes a notification from a browser.
create function public.mark_notifications_read(ids uuid[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare changed integer;
begin
  update public.notifications set read_at = now() where recipient_id = auth.uid() and id = any(ids) and read_at is null;
  get diagnostics changed = row_count;
  return changed;
end $$;

create function public.mark_all_notifications_read() returns integer
language plpgsql security definer set search_path = '' as $$
declare changed integer;
begin
  update public.notifications set read_at = now() where recipient_id = auth.uid() and read_at is null;
  get diagnostics changed = row_count;
  return changed;
end $$;

revoke execute on function public.mark_notifications_read(uuid[]), public.mark_all_notifications_read() from public, anon;
grant execute on function public.mark_notifications_read(uuid[]), public.mark_all_notifications_read() to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Helpers for writing notifications
-- ---------------------------------------------------------------------------------------------------------------

create function private.prefs_of(person uuid) returns public.notification_prefs
language plpgsql security definer set search_path = '' as $$
declare inv public.notification_prefs;
begin
  insert into public.notification_prefs (user_id) values (person) on conflict do nothing;
  select * into inv from public.notification_prefs where user_id = person;
  return inv;
end $$;

-- People who manage a workspace review and approve work.
create function private.managers(target uuid) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select user_id from public.workspace_members where workspace_id = target and role in ('owner', 'admin')
$$;

create function private.zone_of(target uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select time_zone from public.workspaces where id = target), 'UTC')
$$;

-- "Tue Dec 8, 9:00 AM" in the workspace time zone.
create function private.when_text(instant timestamptz, target uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  return to_char(instant at time zone private.zone_of(target), 'Dy Mon FMDD, FMHH12:MI AM');
exception when others then
  return to_char(instant at time zone 'UTC', 'Dy Mon FMDD, FMHH12:MI AM') || ' UTC';
end $$;

-- "2 hours", "35 minutes".
create function private.span_text(span interval) returns text
language sql immutable set search_path = '' as $$
  select case
    when span < interval '1 minute' then 'less than a minute'
    when span < interval '1 hour' then (floor(extract(epoch from span) / 60))::int || case when floor(extract(epoch from span) / 60) = 1 then ' minute' else ' minutes' end
    when span < interval '2 days' then (floor(extract(epoch from span) / 3600))::int || case when floor(extract(epoch from span) / 3600) = 1 then ' hour' else ' hours' end
    else (floor(extract(epoch from span) / 86400))::int || ' days'
  end
$$;

-- Stores one notification. Skips people who are not members, people who muted that kind, and repeats.
create function private.notify(
  target uuid, person uuid, actor uuid, what text, headline text, text_body text,
  for_task uuid, for_meeting uuid, for_project uuid, goes_to text, unique_key text, extra jsonb default '{}'
) returns boolean
language plpgsql security definer set search_path = '' as $$
declare stored integer;
begin
  if person is null then return false; end if;
  if what <> 'workspace_invite' and not exists (select 1 from public.workspace_members where workspace_id = target and user_id = person) then return false; end if;
  if what = any ((private.prefs_of(person)).muted_kinds) then return false; end if;
  insert into public.notifications (workspace_id, recipient_id, actor_id, kind, title, body, task_id, meeting_id, project_id, link, data, dedupe_key)
  values (target, person, actor, what, headline, text_body, for_task, for_meeting, for_project, goes_to, extra, unique_key)
  on conflict (recipient_id, dedupe_key) do nothing;
  get diagnostics stored = row_count;
  return stored > 0;
end $$;

-- Reminders that no longer apply (the task was finished or moved, the meeting changed) are taken away if still unread.
create function private.clear_task_reminders(for_task uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.notifications where task_id = for_task and kind in ('due_soon', 'overdue', 'not_started') and read_at is null
$$;
create function private.clear_meeting_reminders(for_meeting uuid, person uuid default null) returns void
language sql security definer set search_path = '' as $$
  delete from public.notifications where meeting_id = for_meeting and kind = 'meeting_reminder' and read_at is null
    and (person is null or recipient_id = person)
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- 4. Events: a task changes
-- ---------------------------------------------------------------------------------------------------------------

create function private.task_events() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  moment text := extract(epoch from clock_timestamp())::text;
  person uuid;
  late text;
  who text;
begin
  select full_name into who from public.profiles where id = me;
  who := coalesce(who, 'Someone');

  if tg_op = 'INSERT' then
    if new.assignee_id is not null and new.assignee_id is distinct from me then
      perform private.notify(new.workspace_id, new.assignee_id, me, 'task_assigned', 'New task for you',
        who || ' assigned you "' || new.title || '".', new.id, null, new.project_id, '/tasks/' || new.id, 'assigned:' || new.id || ':' || new.assignee_id || ':' || moment);
    end if;
    return new;
  end if;

  if new.assignee_id is distinct from old.assignee_id then
    perform private.clear_task_reminders(new.id);
    if new.assignee_id is not null and new.assignee_id is distinct from me then
      perform private.notify(new.workspace_id, new.assignee_id, me, 'task_assigned',
        case when old.assignee_id is null then 'New task for you' else 'Task reassigned to you' end,
        who || ' assigned you "' || new.title || '".', new.id, null, new.project_id, '/tasks/' || new.id, 'assigned:' || new.id || ':' || new.assignee_id || ':' || moment);
    end if;
    if old.assignee_id is not null and old.assignee_id is distinct from me then
      perform private.notify(new.workspace_id, old.assignee_id, me, 'task_unassigned', 'Task moved to someone else',
        '"' || new.title || '" is no longer assigned to you.', new.id, null, new.project_id, '/tasks/' || new.id, 'unassigned:' || new.id || ':' || old.assignee_id || ':' || moment);
    end if;
  end if;

  if new.due_date is distinct from old.due_date or new.start_at is distinct from old.start_at then
    -- Old reminders were for the old times. The scheduler makes new ones for the new times.
    perform private.clear_task_reminders(new.id);
    if new.due_date is distinct from old.due_date and new.assignee_id is not null and new.assignee_id is distinct from me then
      perform private.notify(new.workspace_id, new.assignee_id, me, 'task_rescheduled', 'Deadline changed',
        '"' || new.title || '" is now due ' || coalesce(to_char(new.due_date, 'Dy Mon FMDD'), 'with no deadline') || '.', new.id, null, new.project_id, '/tasks/' || new.id,
        'rescheduled:' || new.id || ':' || coalesce(new.due_date::text, 'none') || ':' || moment);
    end if;
  end if;

  if new.status is distinct from old.status then
    if new.status in ('in_review', 'done') or new.status = 'backlog' then perform private.clear_task_reminders(new.id); end if;

    if new.status = 'in_review' then
      late := case when new.submitted_late then ' late' else ' on time' end;
      for person in select private.managers(new.workspace_id) loop
        if person is distinct from me then
          perform private.notify(new.workspace_id, person, me,
            case when new.submitted_late then 'task_late_submission' else 'task_submitted' end,
            case when new.submitted_late then 'Late submission' else 'Ready for review' end,
            who || ' submitted "' || new.title || '"' || case when new.submitted_late then ' after the deadline.' else ' for review.' end,
            new.id, null, new.project_id, '/tasks/' || new.id, 'submitted:' || new.id || ':' || moment);
        end if;
      end loop;
    elsif new.status = 'done' then
      if old.status = 'in_review' then
        if new.assignee_id is not null and new.assignee_id is distinct from me then
          perform private.notify(new.workspace_id, new.assignee_id, me, 'task_approved', 'Work approved',
            who || ' approved "' || new.title || '" and marked it done.', new.id, null, new.project_id, '/tasks/' || new.id, 'approved:' || new.id || ':' || moment);
        end if;
      else
        for person in select private.managers(new.workspace_id) loop
          if person is distinct from me then
            perform private.notify(new.workspace_id, person, me, 'task_completed', 'Task completed',
              who || ' completed "' || new.title || '".', new.id, null, new.project_id, '/tasks/' || new.id, 'completed:' || new.id || ':' || moment);
          end if;
        end loop;
        if new.assignee_id is not null and new.assignee_id is distinct from me then
          perform private.notify(new.workspace_id, new.assignee_id, me, 'task_status', 'Task marked done',
            who || ' marked "' || new.title || '" done.', new.id, null, new.project_id, '/tasks/' || new.id, 'status:' || new.id || ':' || moment);
        end if;
      end if;
    elsif old.status = 'in_review' and new.status in ('todo', 'in_progress') then
      if new.assignee_id is not null and new.assignee_id is distinct from me then
        perform private.notify(new.workspace_id, new.assignee_id, me, 'task_changes_requested', 'Changes requested',
          who || ' sent "' || new.title || '" back to ' || case when new.status = 'todo' then 'To do' else 'In progress' end || '.', new.id, null, new.project_id, '/tasks/' || new.id, 'changes:' || new.id || ':' || moment);
      end if;
    elsif new.assignee_id is not null and new.assignee_id is distinct from me then
      perform private.notify(new.workspace_id, new.assignee_id, me, 'task_status', 'Task status changed',
        who || ' moved "' || new.title || '" to ' || case new.status when 'backlog' then 'Later' when 'todo' then 'To do' when 'in_progress' then 'In progress' else new.status end || '.',
        new.id, null, new.project_id, '/tasks/' || new.id, 'status:' || new.id || ':' || moment);
    end if;

    -- The person who submitted sees a clear result.
    if new.status in ('in_review', 'done') and old.status not in ('in_review', 'done') and me is not null then
      perform private.notify(new.workspace_id, me, null, 'submission_result',
        case when new.submitted_late then 'Submitted late' else 'Submitted on time' end,
        case when new.submitted_late
          then '"' || new.title || '" was submitted ' || private.span_text(new.submitted_at - private.deadline_of(new.due_date, new.workspace_id)) || ' after the deadline.'
          else '"' || new.title || '" was submitted' || case when new.due_date is null then '.' else ' before the deadline.' end end,
        new.id, null, new.project_id, '/tasks/' || new.id, 'result:' || new.id || ':' || moment);
    end if;
  end if;
  return new;
end $$;
create trigger tasks_events after insert or update on public.tasks for each row execute function private.task_events();

-- A comment reaches the person doing the task and everyone who commented before. Someone named with @ is told they were mentioned.
create function private.comment_events() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  t public.tasks;
  who text;
  person uuid;
  named uuid[] := '{}';
begin
  select * into t from public.tasks where id = new.task_id;
  if t.id is null then return new; end if;
  select full_name into who from public.profiles where id = new.author_id;
  who := coalesce(who, 'Someone');

  for person in
    select m.user_id from public.workspace_members m join public.profiles p on p.id = m.user_id
    where m.workspace_id = new.workspace_id and m.user_id <> new.author_id
      and position(lower('@' || p.full_name) in lower(new.body)) > 0
  loop
    named := named || person;
    perform private.notify(new.workspace_id, person, new.author_id, 'mention', who || ' mentioned you',
      '"' || left(new.body, 140) || '" on "' || t.title || '".', t.id, null, t.project_id, '/tasks/' || t.id, 'mention:' || new.id || ':' || person);
  end loop;

  for person in
    select distinct x from (
      select t.assignee_id as x
      union select c.author_id from public.comments c where c.task_id = new.task_id
    ) s where x is not null and x <> new.author_id and not (x = any (named))
  loop
    perform private.notify(new.workspace_id, person, new.author_id, 'task_comment', who || ' commented',
      '"' || left(new.body, 140) || '" on "' || t.title || '".', t.id, null, t.project_id, '/tasks/' || t.id, 'comment:' || new.id || ':' || person);
  end loop;
  return new;
end $$;
create trigger comments_events after insert on public.comments for each row execute function private.comment_events();

-- ---------------------------------------------------------------------------------------------------------------
-- 5. Events: a meeting changes
-- ---------------------------------------------------------------------------------------------------------------

create function private.meeting_join_link(link text) returns jsonb
language sql immutable set search_path = '' as $$
  select case when link ~* '^https?://' then jsonb_build_object('join_url', link) else '{}'::jsonb end
$$;

create function private.meeting_events() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  moment text := extract(epoch from clock_timestamp())::text;
  person uuid;
  who text;
  changes text[] := '{}';
begin
  select full_name into who from public.profiles where id = me;
  who := coalesce(who, 'Someone');

  if tg_op = 'INSERT' then
    foreach person in array new.attendee_ids loop
      if person is distinct from me then
        perform private.notify(new.workspace_id, person, me, 'meeting_invited', 'You are invited to a meeting',
          who || ' scheduled "' || new.title || '" for ' || private.when_text(new.starts_at, new.workspace_id) || '.',
          null, new.id, new.project_id, '/meetings/' || new.id, 'invited:' || new.id || ':' || person, private.meeting_join_link(new.video_link));
      end if;
    end loop;
    return new;
  end if;

  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    perform private.clear_meeting_reminders(new.id);
    foreach person in array new.attendee_ids loop
      if person is distinct from me then
        perform private.notify(new.workspace_id, person, me, 'meeting_cancelled', 'Meeting cancelled',
          who || ' cancelled "' || new.title || '" (it was ' || private.when_text(old.starts_at, new.workspace_id) || ').',
          null, new.id, new.project_id, '/meetings/' || new.id, 'cancelled:' || new.id || ':' || person);
      end if;
    end loop;
    return new;
  end if;

  if new.status = 'cancelled' then return new; end if;

  -- People added to the meeting are invited; people taken off lose their reminders.
  foreach person in array new.attendee_ids loop
    if not (person = any (old.attendee_ids)) and person is distinct from me then
      perform private.notify(new.workspace_id, person, me, 'meeting_invited', 'You are invited to a meeting',
        who || ' added you to "' || new.title || '" on ' || private.when_text(new.starts_at, new.workspace_id) || '.',
        null, new.id, new.project_id, '/meetings/' || new.id, 'invited:' || new.id || ':' || person, private.meeting_join_link(new.video_link));
    end if;
  end loop;
  foreach person in array old.attendee_ids loop
    if not (person = any (new.attendee_ids)) then perform private.clear_meeting_reminders(new.id, person); end if;
  end loop;

  if new.starts_at is distinct from old.starts_at or new.duration_minutes is distinct from old.duration_minutes then
    changes := changes || ('time is now ' || private.when_text(new.starts_at, new.workspace_id));
  end if;
  if new.location is distinct from old.location then changes := changes || ('place is now ' || coalesce(nullif(new.location, ''), 'not set')); end if;
  if new.video_link is distinct from old.video_link then changes := changes || 'meeting link changed'; end if;
  if new.title is distinct from old.title then changes := changes || ('renamed to "' || new.title || '"'); end if;

  if array_length(changes, 1) > 0 then
    -- Reminders for the old time are no longer true. The scheduler makes new ones for the new time.
    perform private.clear_meeting_reminders(new.id);
    foreach person in array new.attendee_ids loop
      if person is distinct from me and person = any (old.attendee_ids) then
        perform private.notify(new.workspace_id, person, me, 'meeting_changed', 'Meeting changed',
          '"' || new.title || '": ' || array_to_string(changes, ', ') || '.',
          null, new.id, new.project_id, '/meetings/' || new.id, 'changed:' || new.id || ':' || person || ':' || moment, private.meeting_join_link(new.video_link));
      end if;
    end loop;
  end if;

  if new.approved_at is not null and old.approved_at is null then
    foreach person in array new.attendee_ids loop
      if person is distinct from me then
        perform private.notify(new.workspace_id, person, me, 'minutes_approved', 'Minutes approved',
          who || ' approved the minutes of "' || new.title || '".', null, new.id, new.project_id, '/meetings/' || new.id, 'minutes:' || new.id || ':' || person);
      end if;
    end loop;
  end if;
  return new;
end $$;
create trigger meetings_events after insert or update on public.meetings for each row execute function private.meeting_events();

-- ---------------------------------------------------------------------------------------------------------------
-- 6. Events: people and roles
-- ---------------------------------------------------------------------------------------------------------------

create function private.member_events() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  space text;
  newcomer text;
  person uuid;
begin
  select name into space from public.workspaces where id = new.workspace_id;
  if tg_op = 'INSERT' then
    if new.role = 'owner' then return new; end if;
    select full_name into newcomer from public.profiles where id = new.user_id;
    perform private.notify(new.workspace_id, new.user_id, me, 'member_joined', 'You joined ' || coalesce(space, 'a workspace'),
      'You can now work here as ' || new.role || '.', null, null, null, '/', 'joined:' || new.workspace_id || ':' || new.user_id || ':' || extract(epoch from clock_timestamp())::text);
    for person in select private.managers(new.workspace_id) loop
      if person is distinct from new.user_id then
        perform private.notify(new.workspace_id, person, new.user_id, 'member_joined', coalesce(newcomer, 'Someone') || ' joined',
          coalesce(newcomer, 'Someone') || ' joined ' || coalesce(space, 'the workspace') || ' as ' || new.role || '.', null, null, null, '/settings', 'joined-by:' || new.workspace_id || ':' || new.user_id || ':' || person || ':' || extract(epoch from clock_timestamp())::text);
      end if;
    end loop;
  elsif new.role is distinct from old.role then
    perform private.notify(new.workspace_id, new.user_id, me, 'role_changed', 'Your role changed',
      'You are now ' || new.role || ' in ' || coalesce(space, 'the workspace') || '.', null, null, null, '/', 'role:' || new.workspace_id || ':' || new.user_id || ':' || extract(epoch from clock_timestamp())::text);
  end if;
  return new;
end $$;
create trigger members_events after insert or update of role on public.workspace_members for each row execute function private.member_events();

-- ---------------------------------------------------------------------------------------------------------------
-- 7. The scheduler. Runs every minute on the server, so reminders continue while nobody has the app open.
--    Every rule reads the current task or meeting first, and every alert has a key, so running twice changes nothing.
-- ---------------------------------------------------------------------------------------------------------------

create function private.run_reminders(instant timestamptz default now()) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  t record;
  m record;
  person uuid;
  prefs public.notification_prefs;
  made integer := 0;
  hours integer;
  minutes integer;
  repeat integer;
  zone text;
  left_text text;
  gone text;
begin
  -- Tasks that are still to be done. "Later" tasks are parked on purpose, so they are left alone.
  for t in
    select k.id, k.workspace_id, k.project_id, k.title, k.status, k.assignee_id, k.due_date, k.start_at,
           private.deadline_of(k.due_date, k.workspace_id) as deadline
    from public.tasks k
    where k.status in ('todo', 'in_progress')
  loop
    if t.assignee_id is not null and exists (select 1 from public.workspace_members where workspace_id = t.workspace_id and user_id = t.assignee_id) then
      prefs := private.prefs_of(t.assignee_id);

      -- Due soon: the nearest reminder time that has already passed, while the deadline is still ahead.
      if t.deadline is not null and instant < t.deadline then
        select min(h) into hours from unnest(prefs.due_soon_hours) h where instant >= t.deadline - h * interval '1 hour';
        if hours is not null then
          left_text := private.span_text(t.deadline - instant);
          if private.notify(t.workspace_id, t.assignee_id, null, 'due_soon', 'Due in ' || left_text,
            '"' || t.title || '" is due ' || private.when_text(t.deadline - interval '1 second', t.workspace_id) || ' (end of the day).' ||
              case when t.status = 'todo' then ' It has not been started.' else '' end,
            t.id, null, t.project_id, '/tasks/' || t.id, 'due:' || t.id || ':' || t.due_date || ':' || hours) then made := made + 1; end if;
        end if;
      end if;

      -- Not started: a scheduled start that has passed, or, with no start time, the warning window before the deadline.
      if t.status = 'todo' and (t.deadline is null or instant < t.deadline) then
        if t.start_at is not null and instant >= t.start_at then
          if private.notify(t.workspace_id, t.assignee_id, null, 'not_started', 'Time to start',
            '"' || t.title || '" was meant to start ' || private.when_text(t.start_at, t.workspace_id) || ' and is still To do.',
            t.id, null, t.project_id, '/tasks/' || t.id, 'notstarted:' || t.id || ':' || extract(epoch from t.start_at)::bigint) then made := made + 1; end if;
        elsif t.start_at is null and t.deadline is not null and prefs.unstarted_hours > 0 and instant >= t.deadline - prefs.unstarted_hours * interval '1 hour' then
          if private.notify(t.workspace_id, t.assignee_id, null, 'not_started', 'Not started yet',
            '"' || t.title || '" is still To do and is due ' || private.when_text(t.deadline - interval '1 second', t.workspace_id) || '.',
            t.id, null, t.project_id, '/tasks/' || t.id, 'notstarted:' || t.id || ':due:' || t.due_date) then made := made + 1; end if;
        end if;
      end if;
    end if;

    -- Overdue and not submitted. The first alert goes once to the assignee and the managers. Repeats are optional and go to the assignee.
    if t.deadline is not null and instant >= t.deadline then
      gone := private.span_text(instant - t.deadline);
      for person in select distinct x from (select t.assignee_id as x union select private.managers(t.workspace_id)) s where x is not null loop
        if private.notify(t.workspace_id, person, null, 'overdue', 'Overdue',
          '"' || t.title || '" was due ' || private.when_text(t.deadline - interval '1 second', t.workspace_id) || ' and has not been submitted.',
          t.id, null, t.project_id, '/tasks/' || t.id, 'overdue:' || t.id || ':' || t.due_date || ':0') then made := made + 1; end if;
      end loop;
      if t.assignee_id is not null then
        repeat := (private.prefs_of(t.assignee_id)).overdue_repeat_hours;
        if repeat > 0 and instant - t.deadline >= repeat * interval '1 hour' then
          if private.notify(t.workspace_id, t.assignee_id, null, 'overdue', 'Still overdue',
            '"' || t.title || '" is ' || gone || ' past its deadline.',
            t.id, null, t.project_id, '/tasks/' || t.id, 'overdue:' || t.id || ':' || t.due_date || ':' || floor(extract(epoch from instant - t.deadline) / (repeat * 3600))::int) then made := made + 1; end if;
        end if;
      end if;
    end if;
  end loop;

  -- Meetings that are planned and have not ended. A reminder is for the meeting's current time: a new time means new keys.
  for m in
    select g.id, g.workspace_id, g.project_id, g.title, g.starts_at, g.duration_minutes, g.attendee_ids, g.organizer_id, g.video_link, g.reminder_minutes
    from public.meetings g
    where g.status = 'scheduled' and g.starts_at + g.duration_minutes * interval '1 minute' > instant and g.starts_at - interval '2 days' <= instant
  loop
    for person in select distinct x from unnest(m.attendee_ids || m.organizer_id) x where x is not null loop
      if not exists (select 1 from public.workspace_members where workspace_id = m.workspace_id and user_id = person) then continue; end if;
      prefs := private.prefs_of(person);
      select min(x) into minutes from unnest(case when m.reminder_minutes > 0 then prefs.meeting_minutes || m.reminder_minutes else prefs.meeting_minutes end) x
        where instant >= m.starts_at - x * interval '1 minute';
      if minutes is null then continue; end if;
      if instant < m.starts_at then
        if private.notify(m.workspace_id, person, null, 'meeting_reminder', 'Starts in ' || private.span_text(m.starts_at - instant),
          '"' || m.title || '" is on ' || private.when_text(m.starts_at, m.workspace_id) || '.',
          null, m.id, m.project_id, '/meetings/' || m.id, 'meet:' || m.id || ':' || extract(epoch from m.starts_at)::bigint || ':' || minutes,
          private.meeting_join_link(m.video_link)) then made := made + 1; end if;
      elsif minutes = 0 then
        if private.notify(m.workspace_id, person, null, 'meeting_reminder', 'Starting now',
          '"' || m.title || '" is starting now.', null, m.id, m.project_id, '/meetings/' || m.id,
          'meet:' || m.id || ':' || extract(epoch from m.starts_at)::bigint || ':0', private.meeting_join_link(m.video_link)) then made := made + 1; end if;
      end if;
    end loop;
  end loop;
  return made;
end $$;

-- Only the database itself runs the scheduler. Nobody can call it from the API.
revoke execute on function
  private.run_reminders(timestamptz), private.notify(uuid, uuid, uuid, text, text, text, uuid, uuid, uuid, text, text, jsonb),
  private.prefs_of(uuid), private.managers(uuid), private.clear_task_reminders(uuid), private.clear_meeting_reminders(uuid, uuid)
  from public, anon, authenticated;

-- Runs the scheduler every minute where pg_cron is available (it is on Supabase). Elsewhere, call private.run_reminders() on a timer.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('cohivra-reminders', '* * * * *', 'select private.run_reminders()');
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 8. Invitation links
-- ---------------------------------------------------------------------------------------------------------------

alter table public.workspace_invites
  add column token uuid not null default gen_random_uuid() unique,
  add column expires_at timestamptz not null default now() + interval '14 days',
  add column revoked_at timestamptz,
  add column accepted_at timestamptz,
  add column accepted_by uuid references public.profiles (id) on delete set null;
create index on public.workspace_invites (accepted_by);

-- Joining now takes an explicit accept on the invitation, so signing in alone no longer joins anything.
create or replace function public.claim_invites() returns integer
language sql stable security definer set search_path = '' as $$ select 0 $$;

-- Creates (or renews) an invitation for one Gmail address. The link works once, until it expires, for that address only.
create function public.create_invite(target_workspace uuid, member_email text, member_role text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  caller text := private.role_in(target_workspace);
  address text := lower(trim(member_email));
  made uuid;
  existing uuid;
  space text;
  inviter text;
begin
  if caller is null or caller not in ('owner', 'admin') then raise exception 'Only owners and admins can invite people'; end if;
  if member_role not in ('admin', 'member', 'viewer') then raise exception 'Unknown role'; end if;
  if member_role = 'admin' and caller <> 'owner' then raise exception 'Only an owner can add admins'; end if;
  if address !~ '^[^@[:space:]]+@gmail\.com$' then raise exception 'Only Gmail addresses can be invited'; end if;
  select id into existing from public.profiles where lower(email) = address;
  if existing is not null and exists (select 1 from public.workspace_members where workspace_id = target_workspace and user_id = existing) then
    raise exception 'That person is already a member';
  end if;
  insert into public.workspace_invites (workspace_id, email, role, invited_by)
  values (target_workspace, address, member_role, auth.uid())
  on conflict (workspace_id, email) do update
    set role = excluded.role, invited_by = excluded.invited_by, created_at = now(), token = gen_random_uuid(),
        expires_at = now() + interval '14 days', revoked_at = null, accepted_at = null, accepted_by = null
  returning token into made;
  if existing is not null then
    select name into space from public.workspaces where id = target_workspace;
    select full_name into inviter from public.profiles where id = auth.uid();
    perform private.notify(target_workspace, existing, auth.uid(), 'workspace_invite', 'You are invited to ' || coalesce(space, 'a workspace'),
      coalesce(inviter, 'Someone') || ' invited you as ' || member_role || '.', null, null, null, '/invite/' || made, 'invite:' || made);
  end if;
  return jsonb_build_object('token', made, 'status', 'invited');
end $$;

create function public.revoke_invite(target_workspace uuid, member_email text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if private.role_in(target_workspace) not in ('owner', 'admin') then raise exception 'Only owners and admins can cancel invitations'; end if;
  update public.workspace_invites set revoked_at = now()
  where workspace_id = target_workspace and email = lower(trim(member_email)) and accepted_at is null and revoked_at is null;
end $$;

-- What anyone holding the link may see before signing in: the workspace, the role and whether the link still works.
create function public.invite_preview(invite_token uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  inv public.workspace_invites;
  space text;
  inviter text;
  mine text;
  state text;
begin
  select * into inv from public.workspace_invites where token = invite_token;
  if inv.token is null then return jsonb_build_object('status', 'invalid'); end if;
  select name into space from public.workspaces where id = inv.workspace_id;
  select full_name into inviter from public.profiles where id = inv.invited_by;
  state := case
    when inv.revoked_at is not null then 'revoked'
    when inv.accepted_at is not null then 'accepted'
    when inv.expires_at <= now() then 'expired'
    else 'valid' end;
  if auth.uid() is not null then select lower(email) into mine from auth.users where id = auth.uid() and email_confirmed_at is not null; end if;
  return jsonb_build_object(
    'status', state, 'workspace_name', space, 'role', inv.role, 'invited_by', inviter,
    'email_hint', left(inv.email, 1) || '***@' || split_part(inv.email, '@', 2),
    'matches_me', case when mine is null then null else mine = inv.email end);
end $$;

-- Accepts an invitation as the signed-in person. Gives back what happened, or says clearly why it cannot.
create function public.accept_invite(invite_token uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  inv public.workspace_invites;
  mine text;
  who text;
  person uuid;
begin
  if me is null then raise exception 'sign_in_required'; end if;
  select * into inv from public.workspace_invites where token = invite_token for update;
  if inv.token is null then raise exception 'invite_invalid'; end if;
  select lower(email) into mine from auth.users where id = me and email_confirmed_at is not null;
  if mine is null or mine <> inv.email then raise exception 'invite_wrong_account'; end if;
  if inv.revoked_at is not null then raise exception 'invite_revoked'; end if;
  if inv.accepted_at is not null then
    if inv.accepted_by = me and exists (select 1 from public.workspace_members where workspace_id = inv.workspace_id and user_id = me) then
      return jsonb_build_object('status', 'already_member', 'workspace_id', inv.workspace_id);
    end if;
    raise exception 'invite_used';
  end if;
  if inv.expires_at <= now() then raise exception 'invite_expired'; end if;
  insert into public.workspace_members (workspace_id, user_id, role) values (inv.workspace_id, me, inv.role)
  on conflict (workspace_id, user_id) do nothing;
  update public.workspace_invites set accepted_at = now(), accepted_by = me where token = invite_token;
  select full_name into who from public.profiles where id = me;
  for person in select distinct x from (select inv.invited_by as x union select private.managers(inv.workspace_id)) s where x is not null loop
    perform private.notify(inv.workspace_id, person, me, 'invite_accepted', coalesce(who, 'Someone') || ' accepted the invitation',
      coalesce(who, 'Someone') || ' joined as ' || inv.role || '.', null, null, null, '/settings', 'accepted:' || inv.token || ':' || person);
  end loop;
  return jsonb_build_object('status', 'joined', 'workspace_id', inv.workspace_id, 'role', inv.role);
end $$;

-- Invitations waiting for the signed-in person's confirmed email address.
create function public.my_invites() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('token', i.token, 'workspace_name', w.name, 'role', i.role, 'expires_at', i.expires_at) order by i.created_at), '[]'::jsonb)
  from public.workspace_invites i
  join public.workspaces w on w.id = i.workspace_id
  join auth.users u on u.id = auth.uid() and u.email_confirmed_at is not null and lower(u.email) = i.email
  where i.revoked_at is null and i.accepted_at is null and i.expires_at > now()
$$;

revoke execute on function public.create_invite(uuid, text, text), public.revoke_invite(uuid, text), public.accept_invite(uuid), public.my_invites() from public, anon;
grant execute on function public.create_invite(uuid, text, text), public.revoke_invite(uuid, text), public.accept_invite(uuid), public.my_invites() to authenticated;
revoke execute on function public.invite_preview(uuid) from public;
grant execute on function public.invite_preview(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- 9. Gmail-only Google sign-in
-- ---------------------------------------------------------------------------------------------------------------

-- Google's own stable account number (the "sub") belongs to one person. It is kept apart from the profile, which
-- teammates can read, and from the email address, which a person can change.
create table public.google_identities (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  google_sub text not null unique
);
alter table public.google_identities enable row level security;
revoke all on public.google_identities from anon, authenticated;

-- The server refuses a new Google account unless it is a verified @gmail.com address.
create function private.only_verified_gmail() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(new.raw_app_meta_data ->> 'provider', 'email') = 'google' then
    if lower(coalesce(new.email, '')) !~ '^[^@[:space:]]+@gmail\.com$' then
      raise exception 'Only Gmail accounts can sign in with Google.';
    end if;
    if new.email_confirmed_at is null and coalesce(new.raw_user_meta_data ->> 'email_verified', 'false') <> 'true' then
      raise exception 'Your Google email address is not verified.';
    end if;
  end if;
  return new;
end $$;
create trigger auth_only_verified_gmail before insert on auth.users for each row execute function private.only_verified_gmail();

create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare sub text := coalesce(new.raw_user_meta_data ->> 'provider_id', new.raw_user_meta_data ->> 'sub');
begin
  insert into public.profiles (id, full_name, email)
  values (new.id, coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), nullif(new.raw_user_meta_data ->> 'name', ''), split_part(new.email, '@', 1)), new.email);
  if coalesce(new.raw_app_meta_data ->> 'provider', 'email') = 'google' and sub is not null then
    insert into public.google_identities (user_id, google_sub) values (new.id, sub) on conflict do nothing;
  end if;
  return new;
end $$;

-- Called after each sign-in: ties the Google account number to the person, so signing in again never makes a second account.
create function public.sync_google_identity() returns void
language plpgsql security definer set search_path = '' as $$
declare sub text;
begin
  if auth.uid() is null then return; end if;
  select provider_id into sub from auth.identities where user_id = auth.uid() and provider = 'google' limit 1;
  if sub is not null then
    insert into public.google_identities (user_id, google_sub) values (auth.uid(), sub) on conflict (user_id) do nothing;
  end if;
end $$;
revoke execute on function public.sync_google_identity() from public, anon;
grant execute on function public.sync_google_identity() to authenticated;
