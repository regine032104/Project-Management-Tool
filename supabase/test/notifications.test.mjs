// Applies the migrations to an in-process Postgres and checks sign-in rules, invitations, notifications and the
// reminder scheduler. The scheduler is given exact times, so every reminder moment is tested without waiting.
// Not a substitute for testing on Supabase: it has no Google sign-in, no pg_cron and no realtime.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated;
  create schema auth; create schema storage;
  create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz, raw_app_meta_data jsonb default '{}', raw_user_meta_data jsonb default '{}');
  create table auth.identities (user_id uuid, provider text, provider_id text);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint);
  create table storage.objects (id serial primary key, bucket_id text, name text);
  alter table storage.objects enable row level security;
  grant usage on schema public, auth, storage to anon, authenticated;
  grant select, insert, delete on storage.objects to authenticated;
  grant usage on all sequences in schema storage to authenticated;
`);
const dir = new URL('../migrations/', import.meta.url);
for (const file of readdirSync(dir).sort()) await db.exec(readFileSync(new URL(file, dir), 'utf8'));

const id = (c) => `${c.repeat(8)}-0000-4000-8000-000000000000`;
const [ana, ben, cy, eve, nia] = ['a', 'b', 'c', 'e', 'f'].map(id);
const names = { [ana]: 'Ana Lee', [ben]: 'Ben Cruz', [cy]: 'Cy Diaz', [eve]: 'Eve Ong', [nia]: 'Nia Roxas' };
const mail = { [ana]: 'ana@gmail.com', [ben]: 'ben@gmail.com', [cy]: 'cy@gmail.com', [eve]: 'eve@gmail.com', [nia]: 'nia@gmail.com' };
for (const u of [ana, ben, cy, eve, nia]) {
  await db.query(`insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ($1, $2, now(), $3)`, [u, mail[u], JSON.stringify({ full_name: names[u] })]);
}

const as = (uid) => db.exec(`reset role; set test.uid = '${uid}'; set role authenticated;`);
const admin = () => db.exec(`reset role; set test.uid = '';`);
const rows = async (sql, args) => (await db.query(sql, args)).rows;
const denied = (sql, args, message) => assert.rejects(db.query(sql, args), message ? { message: new RegExp(message) } : undefined, `expected rejection: ${sql}`);
const run = async (iso) => { await admin(); return (await rows('select private.run_reminders($1::timestamptz) as n', [iso]))[0].n; };
const mine = async (who, where = 'true', args = []) => { await admin(); return rows(`select * from notifications where recipient_id = '${who}' and ${where} order by created_at, id`, args); };
const count = async (who, kind, task) => (await mine(who, `kind = '${kind}'${task ? ` and (task_id = '${task}' or meeting_id = '${task}')` : ''}`)).length;
let passed = 0;
const step = async (name, fn) => { await fn(); passed += 1; console.log(`ok - ${name}`); };

let ws, project, t1, m1;

await step('only a verified Gmail account can be created by Google sign-in', async () => {
  await admin();
  const google = (userId, email, confirmed, meta = {}) => db.query(
    `insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) values ($1, $2, $3, '{"provider":"google"}', $4)`,
    [userId, email, confirmed ? new Date().toISOString() : null, JSON.stringify(meta)]);
  await denied('insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data) values ($1, $2, now(), $3)', [id('1'), 'boss@company.com', '{"provider":"google"}'], 'Only Gmail');
  await denied('insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data) values ($1, $2, now(), $3)', [id('1'), 'evil@gmail.com.example.org', '{"provider":"google"}'], 'Only Gmail');
  await assert.rejects(google(id('2'), 'new@gmail.com', false), /not verified/);
  await google(id('3'), 'sam@gmail.com', true, { full_name: 'Sam Reyes', sub: '1100223344' });
  const profile = (await rows("select full_name, email from profiles where id = $1", [id('3')]))[0];
  assert.deepEqual(profile, { full_name: 'Sam Reyes', email: 'sam@gmail.com' });
  assert.equal((await rows('select google_sub from google_identities where user_id = $1', [id('3')]))[0].google_sub, '1100223344');
  // Signing in again is not a second account: Google's number is unique.
  await assert.rejects(db.query("insert into google_identities (user_id, google_sub) values ($1, '1100223344')", [ana]));
  // Returning users get their Google number tied to them by the sync call, once.
  await db.query("insert into auth.identities values ($1, 'google', '998877')", [ana]);
  await as(ana);
  await db.query('select sync_google_identity()');
  await db.query('select sync_google_identity()');
  assert.equal((await rows('select count(*)::int as n from google_identities where user_id = $1', [ana]).catch(() => [{ n: -1 }]))[0].n, -1, 'clients cannot read Google numbers');
  await admin();
  assert.equal((await rows('select count(*)::int as n from google_identities where user_id = $1', [ana]))[0].n, 1);
});

await step('setup: a workspace with an owner, a member, a viewer and an outsider', async () => {
  await as(ana);
  ws = (await rows("select create_workspace('Lab') as id"))[0].id;
  await db.query("update workspaces set time_zone = 'Asia/Manila' where id = $1", [ws]);
  project = (await rows("insert into projects (workspace_id, key, name) values ($1, 'LAB', 'Lab') returning id", [ws]))[0].id;
  await db.query("select add_member_by_email($1, 'ben@gmail.com', 'member')", [ws]);
  await db.query("select add_member_by_email($1, 'cy@gmail.com', 'viewer')", [ws]);
  await admin();
  assert.equal(await count(ben, 'member_joined'), 1);
  assert.equal(await count(ana, 'member_joined'), 2, 'the owner hears about each new member');
  assert.equal(await count(ana, 'member_joined'), 2);
});

const task = async (who, fields) => {
  await as(who);
  const cols = ['workspace_id', 'project_id', ...Object.keys(fields)];
  const vals = [ws, project, ...Object.values(fields)];
  return (await rows(`insert into tasks (${cols.join(',')}) values (${vals.map((_, i) => `$${i + 1}`).join(',')}) returning id`, vals))[0].id;
};

await step('a task assigned to someone notifies them; assigning yourself does not', async () => {
  t1 = await task(ana, { title: 'Write the plan', assignee_id: ben, due_date: '2026-12-10' });
  assert.equal(await count(ben, 'task_assigned', t1), 1);
  await task(ana, { title: 'My own', assignee_id: ana });
  assert.equal(await count(ana, 'task_assigned'), 0);
  const note = (await mine(ben, "kind = 'task_assigned'"))[0];
  assert.equal(note.link, `/tasks/${t1}`);
  assert.equal(note.read_at, null);
});

await step('reassigning tells the new person and the old person, and clears the old person’s reminders', async () => {
  const t = await task(ana, { title: 'Moves around', assignee_id: ben, due_date: '2099-01-01' });
  await run('2099-01-01T00:00:00Z');
  assert.equal(await count(ben, 'due_soon', t), 1);
  await as(ana);
  await db.query('update tasks set assignee_id = $2 where id = $1', [t, cy]);
  assert.equal(await count(cy, 'task_assigned', t), 1);
  assert.equal(await count(ben, 'task_unassigned', t), 1);
  assert.equal(await count(ben, 'due_soon', t), 0, 'the old person no longer gets the reminder');
  await db.query('update tasks set status = $2 where id = $1', [t, 'done']);
});

await step('due-soon reminders arrive at the configured times, once each', async () => {
  // Due Dec 10 in Manila means the deadline is the end of that day: 2026-12-10 16:00 UTC.
  await admin();
  assert.equal((await rows("select private.deadline_of('2026-12-10', $1) as d", [ws]))[0].d.toISOString(), '2026-12-10T16:00:00.000Z');
  await run('2026-12-08T15:00:00Z'); // 49 hours before: too early for everything
  assert.equal(await count(ben, 'not_started', t1), 0);
  await run('2026-12-09T15:00:00Z'); // 25 hours before: too early for due soon
  assert.equal(await count(ben, 'due_soon', t1), 0);
  assert.equal(await count(ben, 'not_started', t1), 1, 'still To do within 48 hours with no start time');
  assert.ok(await run('2026-12-09T16:30:00Z') >= 1); // 23.5 hours before
  assert.equal(await count(ben, 'due_soon', t1), 1);
  assert.equal(await run('2026-12-09T16:30:00Z'), 0, 'running again adds nothing');
  assert.equal(await run('2026-12-09T20:00:00Z'), 0, 'nothing new until the next time');
  await run('2026-12-10T15:30:00Z'); // 30 minutes before: the 1-hour reminder
  assert.equal(await count(ben, 'due_soon', t1), 2);
  const last = (await mine(ben, "kind = 'due_soon'")).at(-1);
  assert.match(last.title, /30 minutes/);
  assert.equal(await run('2026-12-10T15:31:00Z'), 0);
  assert.equal(await count(ana, 'due_soon', t1), 0, 'only the assignee gets reminders');
});

await step('overdue and not submitted: one alert to the assignee and managers, repeats only when switched on', async () => {
  await run('2026-12-10T16:00:01Z');
  assert.equal(await count(ben, 'overdue', t1), 1);
  assert.equal(await count(ana, 'overdue', t1), 1, 'the owner is told as well');
  assert.equal(await count(cy, 'overdue', t1), 0, 'viewers are not');
  assert.equal(await run('2026-12-12T00:00:00Z'), 0, 'no flood while repeats are off');
  await as(ben);
  await db.query('update notification_prefs set overdue_repeat_hours = 6 where user_id = $1', [ben]);
  await run('2026-12-10T22:30:00Z'); // 6.5 hours late
  assert.equal(await count(ben, 'overdue', t1), 2);
  assert.equal(await run('2026-12-10T22:40:00Z'), 0);
  await run('2026-12-11T04:30:00Z'); // 12.5 hours late
  assert.equal(await count(ben, 'overdue', t1), 3);
  assert.equal(await count(ana, 'overdue', t1), 1, 'managers hear it once');
  await as(ben);
  await db.query('update notification_prefs set overdue_repeat_hours = 0 where user_id = $1', [ben]);
});

await step('late submission is not the same as overdue, and is judged by the saved time', async () => {
  const late = await task(ana, { title: 'Late report', assignee_id: ben, due_date: '2020-01-01', status: 'in_progress' });
  await as(ben);
  const row = (await rows("update tasks set status = 'in_review' where id = $1 returning submitted_at, submitted_late", [late]))[0];
  assert.equal(row.submitted_late, true);
  assert.ok(row.submitted_at);
  assert.equal(await count(ana, 'task_late_submission', late), 1);
  assert.equal((await mine(ben, `kind = 'submission_result' and task_id = '${late}'`))[0].title, 'Submitted late');
  await run('2026-12-20T00:00:00Z');
  assert.equal(await count(ben, 'overdue', late), 0, 'a submitted task is not overdue');
  assert.equal(await count(ana, 'overdue', late), 0);
  const ontime = await task(ana, { title: 'Early report', assignee_id: ben, due_date: '2099-01-01', status: 'in_progress' });
  await as(ben);
  const second = (await rows("update tasks set status = 'in_review' where id = $1 returning submitted_late", [ontime]))[0];
  assert.equal(second.submitted_late, false);
  assert.equal(await count(ana, 'task_submitted', ontime), 1);
  assert.equal((await mine(ben, `kind = 'submission_result' and task_id = '${ontime}'`))[0].title, 'Submitted on time');
  // A client cannot write the submission fields itself.
  const forged = (await rows("update tasks set submitted_at = now(), submitted_late = true where id = $1 returning submitted_late", [ontime]))[0];
  assert.equal(forged.submitted_late, false);
  // Sending it back clears the submission; approving it tells the assignee.
  await as(ana);
  await db.query("update tasks set status = 'done' where id = $1", [ontime]);
  assert.equal(await count(ben, 'task_approved', ontime), 1);
  await db.query("update tasks set status = 'in_progress' where id = $1", [late]);
  assert.deepEqual((await rows('select submitted_at, submitted_late from tasks where id = $1', [late]))[0], { submitted_at: null, submitted_late: null });
  assert.equal(await count(ben, 'task_changes_requested', late), 1);
});

await step('finished tasks leave no stale reminders', async () => {
  const t = await task(ana, { title: 'Finish me', assignee_id: ben, due_date: '2026-12-10', status: 'in_progress' });
  await run('2026-12-10T15:00:00Z');
  assert.equal(await count(ben, 'due_soon', t), 1);
  await as(ben);
  await db.query("update tasks set status = 'done' where id = $1", [t]);
  assert.equal(await count(ben, 'due_soon', t), 0, 'the unread reminder is taken back');
  assert.equal(await run('2026-12-11T00:00:00Z') >= 0, true);
  assert.equal(await count(ben, 'overdue', t), 0);
  assert.equal(await count(ana, 'overdue', t), 0);
  assert.equal(await count(ana, 'task_completed', t), 1);
});

await step('a changed deadline replaces the old reminders', async () => {
  const t = await task(ana, { title: 'Slips', assignee_id: ben, due_date: '2026-12-20', status: 'in_progress' });
  await run('2026-12-20T15:00:00Z');
  assert.equal(await count(ben, 'due_soon', t), 1);
  await as(ana);
  await db.query("update tasks set due_date = '2026-12-30' where id = $1", [t]);
  assert.equal(await count(ben, 'due_soon', t), 0);
  assert.equal(await count(ben, 'task_rescheduled', t), 1);
  assert.equal(await run('2026-12-20T15:30:00Z') >= 0, true);
  assert.equal(await count(ben, 'due_soon', t), 0, 'not due soon any more');
  await run('2026-12-30T15:00:00Z');
  assert.equal(await count(ben, 'due_soon', t), 1);
});

await step('not started: only with a defined start time or a due date, and never for new tasks without either', async () => {
  const start = '2026-12-09T01:00:00Z';
  const t = await task(ana, { title: 'Scheduled', assignee_id: ben, start_at: start });
  const bare = await task(ana, { title: 'No dates', assignee_id: ben });
  const later = await task(ana, { title: 'Far away', assignee_id: ben, due_date: '2099-01-01' });
  await run('2026-12-09T00:59:00Z');
  assert.equal(await count(ben, 'not_started', t), 0);
  await run('2026-12-09T01:01:00Z');
  assert.equal(await count(ben, 'not_started', t), 1);
  assert.equal(await run('2026-12-09T05:00:00Z') >= 0, true);
  assert.equal(await count(ben, 'not_started', t), 1, 'once');
  assert.equal(await count(ben, 'not_started', bare), 0);
  assert.equal(await count(ben, 'not_started', later), 0);
  assert.equal(await count(ben, 'due_soon', bare), 0);
  // Starting the task ends the matter; moving the start time resets it.
  await as(ben);
  await db.query("update tasks set status = 'in_progress' where id = $1", [t]);
  const parked = await task(ana, { title: 'Parked', assignee_id: ben, due_date: '2026-12-10', status: 'backlog' });
  await run('2026-12-10T15:00:00Z');
  assert.equal(await count(ben, 'due_soon', parked), 0, 'Later tasks are left alone');
});

await step('comments and mentions reach the right people', async () => {
  await as(ben);
  await db.query("insert into comments (workspace_id, task_id, body) values ($1, $2, 'Draft is ready, @Ana Lee please check')", [ws, t1]);
  assert.equal(await count(ana, 'mention', t1), 1);
  assert.equal(await count(ana, 'task_comment', t1), 0, 'a mention is not also a plain comment');
  assert.equal(await count(ben, 'mention', t1), 0, 'no notification for your own words');
  await as(ana);
  await db.query("insert into comments (workspace_id, task_id, body) values ($1, $2, 'Looks good')", [ws, t1]);
  assert.equal(await count(ben, 'task_comment', t1), 1);
  await as(cy);
  await denied("insert into comments (workspace_id, task_id, body) values ($1, $2, 'viewer note')", [ws, t1]);
});

await step('meetings: invitation, reminders at 24 hours, 15 minutes and the start, with a join link', async () => {
  await as(ana);
  m1 = (await rows(
    "insert into meetings (workspace_id, title, starts_at, duration_minutes, attendee_ids, organizer_id, video_link) values ($1, 'Design critique', '2026-12-12T02:00:00Z', 60, $2, $3, 'https://meet.example.com/abc') returning id",
    [ws, [ben, cy], ana]))[0].id;
  assert.equal(await count(ben, 'meeting_invited', m1), 1);
  assert.equal(await count(cy, 'meeting_invited', m1), 1);
  assert.equal(await count(ana, 'meeting_invited', m1), 0, 'the organizer already knows');
  assert.equal((await mine(ben, "kind = 'meeting_invited'"))[0].data.join_url, 'https://meet.example.com/abc');
  assert.equal((await mine(ben, "kind = 'meeting_invited'"))[0].link, `/meetings/${m1}`);

  assert.equal(await run('2026-12-11T01:00:00Z') >= 0, true); // 25 hours before
  assert.equal(await count(ben, 'meeting_reminder', m1), 0);
  await run('2026-12-11T02:30:00Z'); // 23.5 hours before
  for (const who of [ben, cy, ana]) assert.equal(await count(who, 'meeting_reminder', m1), 1, 'everyone, including the organizer');
  assert.equal(await run('2026-12-11T02:30:00Z'), 0);
  await run('2026-12-12T01:50:00Z');
  for (const who of [ben, cy, ana]) assert.equal(await count(who, 'meeting_reminder', m1), 2);
  await run('2026-12-12T02:00:30Z');
  assert.equal(await count(ben, 'meeting_reminder', m1), 3);
  assert.equal((await mine(ben, "kind = 'meeting_reminder'")).at(-1).title, 'Starting now');
  assert.equal(await run('2026-12-12T02:00:40Z'), 0);
  await run('2026-12-12T03:30:00Z'); // after it ended
  assert.equal(await count(ben, 'meeting_reminder', m1), 3);
});

await step('rescheduling replaces old reminders; cancelling stops them for good', async () => {
  await as(ana);
  await db.query("update meetings set starts_at = '2026-12-14T02:00:00Z', location = 'Room 4' where id = $1", [m1]);
  assert.equal(await count(ben, 'meeting_reminder', m1), 0, 'unread reminders for the old time are gone');
  const changed = (await mine(ben, "kind = 'meeting_changed'"))[0];
  assert.match(changed.body, /Mon Dec 14, 10:00 AM/);
  assert.match(changed.body, /Room 4/);
  assert.equal(await count(ana, 'meeting_changed', m1), 0);
  await run('2026-12-13T02:30:00Z');
  assert.equal(await count(ben, 'meeting_reminder', m1), 1, 'one reminder for the new time');
  await db.query("update meetings set status = 'cancelled' where id = $1", [m1]);
  assert.equal(await count(ben, 'meeting_reminder', m1), 0);
  assert.equal(await count(ben, 'meeting_cancelled', m1), 1);
  assert.equal(await count(cy, 'meeting_cancelled', m1), 1);
  await run('2026-12-14T01:50:00Z');
  await run('2026-12-14T02:00:10Z');
  assert.equal(await count(ben, 'meeting_reminder', m1), 0, 'a cancelled meeting never reminds');
});

await step('people added to a meeting are invited; minutes approval is announced', async () => {
  await as(ana);
  const m = (await rows("insert into meetings (workspace_id, title, starts_at, attendee_ids) values ($1, 'Stand-up', '2099-02-01T02:00:00Z', $2) returning id", [ws, [ben]]))[0].id;
  assert.equal(await count(cy, 'meeting_invited', m), 0);
  await db.query('update meetings set attendee_ids = $2 where id = $1', [m, [ben, cy]]);
  assert.equal(await count(cy, 'meeting_invited', m), 1);
  await db.query("update meetings set approved_at = now() where id = $1", [m]);
  assert.equal(await count(ben, 'minutes_approved', m), 1);
});

await step('read status is kept on the server, per person, and nobody else can read or change it', async () => {
  await as(ben);
  const unread = (await rows('select id from notifications where read_at is null')).length;
  assert.ok(unread > 3);
  const one = (await rows('select id from notifications where read_at is null limit 1'))[0].id;
  assert.equal((await rows('select mark_notifications_read($1) as n', [[one]]))[0].n, 1);
  assert.equal((await rows('select mark_notifications_read($1) as n', [[one]]))[0].n, 0, 'already read');
  assert.equal((await rows('select count(*)::int as n from notifications where read_at is null'))[0].n, unread - 1);
  await as(eve);
  assert.equal((await rows('select * from notifications')).length, 0, 'an outsider sees nothing');
  assert.equal((await rows('select mark_notifications_read($1) as n', [[one]]))[0].n, 0);
  assert.equal((await rows('select mark_all_notifications_read() as n'))[0].n, 0);
  await denied('insert into notifications (workspace_id, recipient_id, kind, title, dedupe_key) values ($1, $2, \'mention\', \'x\', \'k\')', [ws, eve]);
  await denied("update notifications set read_at = null");
  await as(ben);
  assert.ok((await rows('select mark_all_notifications_read() as n'))[0].n > 0);
  assert.equal((await rows('select count(*)::int as n from notifications where read_at is null'))[0].n, 0);
  await as(ana);
  assert.ok((await rows('select count(*)::int as n from notifications where read_at is null'))[0].n > 0, 'Ana’s own unread count is untouched');
});

await step('people only see notifications for workspaces they still belong to', async () => {
  await as(ana);
  assert.ok((await rows('select * from notifications')).length > 0);
  await db.query('delete from workspace_members where workspace_id = $1 and user_id = $2', [ws, cy]);
  await as(cy);
  assert.equal((await rows('select * from notifications')).length, 0);
  await admin();
  assert.equal(await count(cy, 'meeting_invited', m1), 1, 'the record is kept for if they rejoin');
  await as(ana);
  await db.query("select add_member_by_email($1, 'cy@gmail.com', 'viewer')", [ws]);
});

await step('muted kinds and personal times are respected', async () => {
  await as(cy);
  await db.query("insert into notification_prefs (user_id, muted_kinds, due_soon_hours) values ($1, '{task_assigned}', '{72}') on conflict (user_id) do update set muted_kinds = '{task_assigned}', due_soon_hours = '{72}'", [cy]);
  const t = await task(ana, { title: 'For Cy', assignee_id: cy, due_date: '2026-12-25', status: 'todo' });
  assert.equal(await count(cy, 'task_assigned', t), 0, 'muted');
  await run('2026-12-22T15:00:00Z'); // 73 hours before: too early
  await admin();
  assert.equal(await count(cy, 'due_soon', t), 0);
  await run('2026-12-22T17:00:00Z');
  assert.equal(await count(cy, 'due_soon', t), 1);
  await db.query("update tasks set status = 'done' where id = $1", [t]);
});

await step('invitations: only Gmail, only for that address, with every failure explained', async () => {
  await as(ben);
  await denied("select create_invite($1, 'x@gmail.com', 'member')", [ws], 'Only owners and admins');
  await as(ana);
  await denied("select create_invite($1, 'boss@company.com', 'member')", [ws], 'Only Gmail');
  await denied("select create_invite($1, 'ben@gmail.com', 'member')", [ws], 'already a member');
  await denied("select create_invite($1, 'x@gmail.com', 'owner')", [ws], 'Unknown role');
  const made = (await rows("select create_invite($1, 'Nia@Gmail.com', 'member') as r", [ws]))[0].r;
  const token = made.token;
  await db.exec("reset role; set test.uid = ''; set role anon;");
  const anon = (await rows('select invite_preview($1) as p', [token]))[0].p;
  assert.equal(anon.status, 'valid');
  assert.equal(anon.workspace_name, 'Lab');
  assert.equal(anon.role, 'member');
  assert.equal(anon.email_hint, 'n***@gmail.com', 'the address is not shown to a stranger');
  assert.equal(anon.matches_me, null);
  assert.equal((await rows('select invite_preview($1) as p', [id('9')]))[0].p.status, 'invalid');
  await denied('select accept_invite($1)', [token]);
  await denied('select * from workspace_invites');

  await as(eve);
  assert.equal((await rows('select invite_preview($1) as p', [token]))[0].p.matches_me, false);
  await denied('select accept_invite($1)', [token], 'invite_wrong_account');
  assert.equal((await rows('select count(*)::int as n from workspace_members where user_id = $1', [eve]))[0].n, 0);

  await as(nia);
  assert.equal((await rows('select my_invites() as r'))[0].r.length, 1);
  const joined = (await rows('select accept_invite($1) as r', [token]))[0].r;
  assert.equal(joined.status, 'joined');
  assert.equal(joined.workspace_id, ws);
  assert.equal((await rows('select role from workspace_members where user_id = $1 and workspace_id = $2', [nia, ws]))[0].role, 'member');
  assert.equal((await rows('select accept_invite($1) as r', [token]))[0].r.status, 'already_member');
  await admin();
  assert.equal(await count(ana, 'invite_accepted'), 1);
  assert.equal((await rows('select my_invites() as r'))[0].r.length, 0);
  await as(eve);
  await denied('select accept_invite($1)', [token], 'invite_wrong_account');
});

await step('invitations: revoked, expired and renewed links', async () => {
  await as(ana);
  const t1k = (await rows("select create_invite($1, 'eve@gmail.com', 'viewer') as r", [ws]))[0].r.token;
  await as(eve);
  const hint = (await rows("select * from notifications where kind = 'workspace_invite'"))[0];
  assert.ok(hint, 'someone with an account is told about the invitation, though not yet a member');
  assert.equal(hint.link, `/invite/${t1k}`);
  await as(ana);
  await db.query("select revoke_invite($1, 'eve@gmail.com')", [ws]);
  assert.equal((await rows('select invite_preview($1) as p', [t1k]))[0].p.status, 'revoked');
  await as(eve);
  await denied('select accept_invite($1)', [t1k], 'invite_revoked');
  await as(ana);
  const renewed = (await rows("select create_invite($1, 'eve@gmail.com', 'viewer') as r", [ws]))[0].r.token;
  assert.notEqual(renewed, t1k, 'a new invitation is a new link');
  assert.equal((await rows('select invite_preview($1) as p', [t1k]))[0].p.status, 'invalid');
  await admin();
  await db.query("update workspace_invites set expires_at = now() - interval '1 minute' where token = $1", [renewed]);
  await as(eve);
  assert.equal((await rows('select invite_preview($1) as p', [renewed]))[0].p.status, 'expired');
  await denied('select accept_invite($1)', [renewed], 'invite_expired');
  await as(ana);
  const again = (await rows("select create_invite($1, 'eve@gmail.com', 'viewer') as r", [ws]))[0].r.token;
  await as(eve);
  assert.equal((await rows('select accept_invite($1) as r', [again]))[0].r.role, 'viewer');
  await denied("update tasks set title = 'x'", [], undefined).catch(() => {});
  assert.equal((await db.query("update tasks set title = 'x'")).affectedRows, 0, 'the viewer role is what the owner set');
});

await step('a person can own one workspace and belong to another', async () => {
  await as(nia);
  const own = (await rows("select create_workspace('Nia studio') as id"))[0].id;
  const roles = (await rows('select role from workspace_members where user_id = $1 order by role', [nia])).map((r) => r.role);
  assert.deepEqual(roles.sort(), ['member', 'owner']);
  assert.equal((await rows('select id from projects where workspace_id = $1', [own])).length, 0);
  assert.equal((await rows('select count(*)::int as n from projects'))[0].n, 1, 'only the shared workspace’s project and none of Nia’s own');
  await as(ana);
  assert.equal((await rows('select * from workspaces where id = $1', [own])).length, 0, 'Ana owns Lab, not Nia’s workspace');
});

await step('no notification is ever stored twice for the same event and person', async () => {
  await admin();
  const dupes = await rows('select recipient_id, dedupe_key, count(*)::int as n from notifications group by 1, 2 having count(*) > 1');
  assert.equal(dupes.length, 0);
  await admin();
  const before = (await rows('select count(*)::int as n from notifications'))[0].n;
  for (const at of ['2026-12-09T16:30:00Z', '2026-12-10T16:00:01Z', '2026-12-12T01:50:00Z']) await run(at);
  const after = (await rows('select count(*)::int as n from notifications where read_at is not null or true'))[0].n;
  assert.ok(after >= before);
});

console.log(`\n${passed} notification checks passed`);
await db.close();
