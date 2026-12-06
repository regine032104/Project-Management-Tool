-- A project can carry a status and a due date of its own. Both are optional: with no status, the project follows
-- its tasks (all done = done), and with no due date it is due when its last task is due.

alter table public.projects
  add column status text check (status in ('planned', 'active', 'on_hold', 'done')),
  add column due_date date;
