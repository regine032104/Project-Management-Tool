-- Invitations by email. Someone who has no account yet can be invited; when they sign up (with a password or a
-- social account) and confirm that email address, they join the workspace with the role they were offered.

create table public.workspace_invites (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  email text not null check (email = lower(email) and length(email) between 3 and 320),
  role text not null check (role in ('admin', 'member', 'viewer')),
  invited_by uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (workspace_id, email)
);
create index on public.workspace_invites (invited_by);
create index on public.workspace_invites (email);

alter table public.workspace_invites enable row level security;
revoke all on public.workspace_invites from anon, authenticated;
grant select, delete on public.workspace_invites to authenticated;
create policy "admins read invites" on public.workspace_invites for select to authenticated
  using (private.role_in(workspace_id) in ('owner', 'admin'));
create policy "admins cancel invites" on public.workspace_invites for delete to authenticated
  using (private.role_in(workspace_id) in ('owner', 'admin'));

-- Adds the person now when they already have an account, otherwise keeps an invitation for when they sign up.
-- Gives back 'added' or 'invited'.
create function public.invite_by_email(target_workspace uuid, member_email text, member_role text) returns text
language plpgsql security definer set search_path = '' as $$
declare caller text := private.role_in(target_workspace); target uuid; address text := lower(trim(member_email));
begin
  if caller is null or caller not in ('owner', 'admin') then raise exception 'Only owners and admins can add members'; end if;
  if member_role not in ('admin', 'member', 'viewer') then raise exception 'Unknown role'; end if;
  if member_role = 'admin' and caller <> 'owner' then raise exception 'Only an owner can add admins'; end if;
  if address !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then raise exception 'That does not look like an email address'; end if;
  select id into target from public.profiles where lower(email) = address;
  if target is not null then
    insert into public.workspace_members (workspace_id, user_id, role) values (target_workspace, target, member_role)
    on conflict (workspace_id, user_id) do nothing;
    return 'added';
  end if;
  insert into public.workspace_invites (workspace_id, email, role) values (target_workspace, address, member_role)
  on conflict (workspace_id, email) do update set role = excluded.role, invited_by = (select auth.uid());
  return 'invited';
end $$;

-- Called by someone who has just signed in: joins every workspace that invited their confirmed email address.
create function public.claim_invites() returns integer
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); address text; joined integer;
begin
  if me is null then return 0; end if;
  select lower(email) into address from auth.users where id = me and email_confirmed_at is not null;
  if address is null then return 0; end if;
  insert into public.workspace_members (workspace_id, user_id, role)
  select workspace_id, me, role from public.workspace_invites where email = address
  on conflict (workspace_id, user_id) do nothing;
  get diagnostics joined = row_count;
  delete from public.workspace_invites where email = address;
  return joined;
end $$;

revoke execute on function public.invite_by_email(uuid, text, text), public.claim_invites() from public, anon;
grant execute on function public.invite_by_email(uuid, text, text), public.claim_invites() to authenticated;
