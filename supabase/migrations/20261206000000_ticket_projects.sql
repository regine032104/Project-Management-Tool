-- Numbering stays project-scoped when an existing ticket moves.
create or replace function private.assign_task_number() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.project_id = old.project_id then
      new.number := old.number;
      return new;
    end if;
    new.sprint_id := null;
  end if;

  if not private.can_edit(new.workspace_id) then
    raise exception 'You cannot add tasks to this workspace' using errcode = '42501';
  end if;
  update public.projects set next_task_number = next_task_number + 1
  where id = new.project_id and workspace_id = new.workspace_id
  returning next_task_number - 1 into new.number;
  if new.number is null then raise exception 'Unknown project'; end if;

  if tg_op = 'UPDATE' then
    select coalesce(max(position), 0) + 1 into new.position
    from public.tasks where workspace_id = new.workspace_id and project_id = new.project_id;
  elsif new.position = 0 then
    new.position := new.number;
  end if;
  return new;
end;
$$;

drop trigger tasks_keep_number on public.tasks;
drop function private.keep_task_number();
drop trigger tasks_number on public.tasks;
create trigger tasks_number before insert or update on public.tasks
for each row execute function private.assign_task_number();

create function private.move_ticket_documents() returns trigger
language plpgsql set search_path = '' as $$
begin
  update public.pages set project_id = new.project_id
  where workspace_id = new.workspace_id and task_id = new.id;
  update public.documents set project_id = new.project_id
  where workspace_id = new.workspace_id and task_id = new.id;
  return null;
end;
$$;

create trigger move_ticket_documents after update of project_id on public.tasks
for each row when (old.project_id is distinct from new.project_id)
execute function private.move_ticket_documents();

-- A page or upload started before a move uses the ticket's project at insertion.
create function private.inherit_ticket_project() returns trigger
language plpgsql set search_path = '' as $$
begin
  select project_id into new.project_id from public.tasks
  where workspace_id = new.workspace_id and id = new.task_id for share;
  return new;
end;
$$;

create trigger pages_ticket_project before insert on public.pages
for each row when (new.task_id is not null) execute function private.inherit_ticket_project();
create trigger documents_ticket_project before insert on public.documents
for each row when (new.task_id is not null) execute function private.inherit_ticket_project();
