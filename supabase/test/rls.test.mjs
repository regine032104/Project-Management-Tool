// Applies the migrations to an in-process Postgres with a minimal stand-in for Supabase's
// auth and storage schemas, then checks the access rules. Not a substitute for testing on Supabase.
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

const [ana, ben, eve] = ['a', 'b', 'e'].map((c) => `${c.repeat(8)}-0000-4000-8000-000000000000`);
for (const [id, email] of [[ana, 'ana@example.com'], [ben, 'ben@example.com'], [eve, 'eve@example.com']]) {
  await db.query('insert into auth.users (id, email) values ($1, $2)', [id, email]);
}
const as = (uid) => db.exec(`reset role; set test.uid = '${uid}'; set role authenticated;`);
const rows = async (sql, args) => (await db.query(sql, args)).rows;
const denied = (sql, args) => assert.rejects(db.query(sql, args), undefined, `expected rejection: ${sql}`);
let passed = 0;
const step = async (name, fn) => { await fn(); passed += 1; console.log(`ok - ${name}`); };

let ws, project, other, otherProject;
await step('a user creates a workspace and owns it', async () => {
  await as(ana);
  ws = (await rows("select create_workspace('Lab') as id"))[0].id;
  assert.equal((await rows('select role from workspace_members'))[0].role, 'owner');
  project = (await rows("insert into projects (workspace_id, key, name) values ($1, 'LAB', 'Lab') returning id", [ws]))[0].id;
});
await step('issue numbers increase per project and are not reused', async () => {
  const add = async () => (await rows("insert into tasks (workspace_id, project_id, title) values ($1, $2, 't') returning id, number", [ws, project]))[0];
  assert.equal((await add()).number, 1);
  const second = await add();
  assert.equal(second.number, 2);
  await db.query('delete from tasks where id = $1', [second.id]);
  assert.equal((await add()).number, 3);
});
await step('outsiders see and change nothing', async () => {
  await as(eve);
  for (const table of ['workspaces', 'projects', 'tasks', 'workspace_members', 'pages', 'page_bodies']) assert.equal((await rows(`select * from ${table}`)).length, 0, table);
  assert.equal((await rows('select * from profiles')).length, 1);
  await denied("insert into projects (workspace_id, key, name) values ($1, 'BAD', 'x')", [ws]);
  await denied("insert into tasks (workspace_id, project_id, title) values ($1, $2, 'x')", [ws, project]);
  await denied("insert into workspace_members (workspace_id, user_id, role) values ($1, $2, 'owner')", [ws, eve]);
  await denied("select add_member_by_email($1, 'eve@example.com', 'member')", [ws]);
  assert.equal((await db.query("update tasks set title = 'x'")).affectedRows, 0);
});
await step('rows cannot reference another workspace', async () => {
  other = (await rows("select create_workspace('Other') as id"))[0].id;
  otherProject = (await rows("insert into projects (workspace_id, key, name) values ($1, 'OTH', 'o') returning id", [other]))[0].id;
  await denied("insert into tasks (workspace_id, project_id, title) values ($1, $2, 'x')", [other, project]);
  await denied("insert into tasks (workspace_id, project_id, title, assignee_id) values ($1, $2, 'x', $3)", [other, otherProject, ana]);
  await denied("insert into documents (workspace_id, name, path, mime) values ($1, 'x', $2, 'text/plain')", [other, `${ws}/stolen`]);
});
await step('project names are unique within a workspace', async () => {
  await as(ana);
  const add = 'insert into projects (workspace_id, key, name) values ($1, $2, $3) returning id';
  const duplicate = { code: '23505', message: 'A project with that name already exists.' };
  await assert.rejects(db.query(add, [ws, 'LAB2', '\tlaB  ']), duplicate);
  const second = (await rows(add, [ws, 'PLAN', 'Planning']))[0].id;
  await assert.rejects(db.query("update projects set name = 'LAB ' where id = $1", [second]), duplicate);
  await db.query("update projects set name = 'Lab' where id = $1", [project]);
  await as(eve);
  assert.equal((await rows(add, [other, 'LAB', 'Lab'])).length, 1);
});
await step('viewers read but cannot write', async () => {
  await as(ana);
  await db.query("select add_member_by_email($1, 'ben@example.com', 'viewer')", [ws]);
  await as(ben);
  assert.ok((await rows('select * from tasks')).length > 0);
  await denied("insert into tasks (workspace_id, project_id, title) values ($1, $2, 'x')", [ws, project]);
  assert.equal((await db.query("update tasks set title = 'x'")).affectedRows, 0);
  assert.equal((await db.query("update workspace_members set role = 'owner'")).affectedRows, 0);
});
await step('files are scoped to the workspace folder', async () => {
  await as(ana);
  await db.query("insert into storage.objects (bucket_id, name) values ('documents', $1)", [`${ws}/a.txt`]);
  await denied("insert into storage.objects (bucket_id, name) values ('documents', 'junk/a.txt')");
  await as(ben);
  assert.equal((await rows('select * from storage.objects')).length, 1);
  await denied("insert into storage.objects (bucket_id, name) values ('documents', $1)", [`${ws}/b.txt`]);
  await as(eve);
  assert.equal((await rows('select * from storage.objects')).length, 0);
});
await step('deleting a meeting keeps its action items', async () => {
  await as(ana);
  const meeting = (await rows("insert into meetings (workspace_id, title, starts_at) values ($1, 'm', now()) returning id", [ws]))[0].id;
  await db.query("insert into tasks (workspace_id, project_id, meeting_id, title) values ($1, $2, $3, 'action')", [ws, project, meeting]);
  await db.query('delete from meetings where id = $1', [meeting]);
  assert.equal((await rows("select meeting_id from tasks where title = 'action'"))[0].meeting_id, null);
});
await step('authorship and issue numbers cannot be forged', async () => {
  await as(ana);
  const doc = (await rows("insert into documents (workspace_id, name, path, mime, uploaded_by) values ($1, 'd', $2, 'text/plain', $3) returning id, uploaded_by", [ws, `${ws}/d`, eve]))[0];
  assert.equal(doc.uploaded_by, ana);
  assert.equal((await rows('update documents set uploaded_by = $2 where id = $1 returning uploaded_by', [doc.id, eve]))[0].uploaded_by, ana);
  assert.notEqual((await rows('update tasks set number = 999 where workspace_id = $1 returning number', [ws]))[0].number, 999);
});
await step('documents keep their text private and take it with them when deleted', async () => {
  await as(ana);
  const meeting = (await rows("insert into meetings (workspace_id, title, starts_at) values ($1, 'planning', now()) returning id", [ws]))[0].id;
  const version = 'cccccccc-0000-4000-8000-000000000000';
  const page = (await rows("insert into pages (workspace_id, meeting_id, kind, title, versions, created_by) values ($1, $2, 'mom', 'Minutes', $3, $4) returning id, created_by", [ws, meeting, JSON.stringify([{ id: version }]), eve]))[0];
  assert.equal(page.created_by, ana);
  const write = 'insert into page_bodies (workspace_id, id, body) values ($1, $2, $3) on conflict (workspace_id, id) do update set body = excluded.body';
  await db.query(write, [ws, page.id, 'first']);
  await db.query(write, [ws, page.id, 'second']);
  await db.query(write, [ws, version, 'older']);
  const file = (await rows("insert into documents (workspace_id, meeting_id, name, path, mime) values ($1, $2, 'slides', $3, 'text/plain') returning id", [ws, meeting, `${ws}/slides`]))[0].id;
  await denied("insert into pages (workspace_id, meeting_id) values ($1, $2)", [other, meeting]);
  await as(ben);
  assert.equal((await rows('select body from page_bodies where id = $1', [page.id]))[0].body, 'second');
  await denied(write, [ws, page.id, 'viewer edit']);
  assert.equal((await db.query("update page_bodies set body = 'x'")).affectedRows, 0);
  assert.equal((await db.query('delete from pages')).affectedRows, 0);
  await as(eve);
  assert.equal((await rows('select * from pages')).length + (await rows('select * from page_bodies')).length, 0);
  await denied(write, [ws, page.id, 'outsider edit']);
  await as(ana);
  await db.query('delete from meetings where id = $1', [meeting]);
  assert.equal((await rows('select * from pages')).length, 0);
  assert.equal((await rows('select * from page_bodies')).length, 0);
  assert.equal((await rows('select meeting_id from documents where id = $1', [file]))[0].meeting_id, null);
});
await step('moving a ticket renumbers it and keeps linked documents and comments', async () => {
  await as(ana);
  const [to] = await rows("insert into projects (workspace_id, key, name) values ($1, 'TAN', 'Tanaw') returning id", [ws]);
  const [sprint] = await rows("insert into sprints (workspace_id, project_id, name) values ($1, $2, 'QA') returning id", [ws, project]);
  const [ticket] = await rows("insert into tasks (workspace_id, project_id, sprint_id, title) values ($1, $2, $3, 'QA UI/UX') returning id", [ws, project, sprint.id]);
  await db.query("insert into tasks (workspace_id, project_id, title, position) values ($1, $2, 'existing', 10)", [ws, to.id]);
  const [page] = await rows("insert into pages (workspace_id, project_id, task_id, kind) values ($1, $2, $3, 'ticket') returning id", [ws, project, ticket.id]);
  const attach = "insert into documents (workspace_id, project_id, task_id, name, path, mime) values ($1, $2, $3, 'file', $4, 'text/plain') returning project_id";
  await db.query(attach, [ws, project, ticket.id, `${ws}/before`]);
  await db.query("insert into comments (workspace_id, task_id, body) values ($1, $2, 'QA comment')", [ws, ticket.id]);
  const move = 'update tasks set project_id = $2 where id = $1 returning project_id, number, position, sprint_id';

  await as(ben);
  assert.deepEqual(await rows(move, [ticket.id, to.id]), []);
  await as(ana);
  await denied(move, [ticket.id, otherProject]);
  assert.deepEqual(await rows(move, [ticket.id, to.id]), [{ project_id: to.id, number: 2, position: 11, sprint_id: null }]);
  assert.deepEqual(await rows(move, [ticket.id, to.id]), [{ project_id: to.id, number: 2, position: 11, sprint_id: null }]);
  assert.equal((await rows('select project_id from pages where id = $1', [page.id]))[0].project_id, to.id);
  assert.equal((await rows('select project_id from documents where task_id = $1', [ticket.id]))[0].project_id, to.id);
  assert.equal((await rows(attach, [ws, project, ticket.id, `${ws}/after`]))[0].project_id, to.id);
  assert.equal((await rows('select body from comments where task_id = $1', [ticket.id]))[0].body, 'QA comment');
});
await step('anonymous visitors cannot read tables', async () => {
  await db.exec("reset role; set test.uid = ''; set role anon;");
  await denied('select * from tasks');
  await denied("select create_workspace('x')");
});
console.log(`\n${passed} database checks passed`);
await db.close();
