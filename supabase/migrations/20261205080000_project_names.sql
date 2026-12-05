create function private.project_name_key(name text) returns text
language sql immutable strict set search_path = '' as $$
  select lower(regexp_replace(name, '^[[:space:]]+|[[:space:]]+$', '', 'g'));
$$;

-- Enforce uniqueness on new names while allowing workspaces with older projects
-- that already share a name to continue loading and editing other fields.
create function private.check_project_name() returns trigger
language plpgsql set search_path = '' as $$
declare
  name_key text := private.project_name_key(new.name);
begin
  if tg_op = 'UPDATE' then
    if old.workspace_id = new.workspace_id and private.project_name_key(old.name) = name_key then
      return new;
    end if;
  end if;

  -- Serialize attempts to claim the same name before checking the workspace.
  perform pg_advisory_xact_lock(hashtextextended('cohivra:project-name:' || new.workspace_id::text || ':' || name_key, 0));

  if exists (
    select from public.projects
    where workspace_id = new.workspace_id and private.project_name_key(name) = name_key
  ) then
    raise unique_violation using message = 'A project with that name already exists.';
  end if;

  return new;
end;
$$;

create trigger check_project_name
before insert or update of name, workspace_id on public.projects
for each row execute function private.check_project_name();
