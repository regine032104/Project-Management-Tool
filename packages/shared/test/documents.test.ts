import assert from 'node:assert/strict';
import { test } from 'node:test';
import { actionItems, actionRows, bodyText, checklist, createLocalStore, emptyWorkspace, heading, isoToZoned, LIVE_TRANSCRIPT_HEADING, meetingIcs, momBody, momState, newBody, para, parseBody, savePage, sharePage, syncActions, table, text, ticketForAi, toCsv, toHtml, toMarkdown, toRtf, zonedToIso, type Meeting, type RichNode, type Snapshot, type Task } from '../src/index';
import { documentResources } from '../src/resources';

test('the Files view can index embedded images and safe document links', () => {
  const link = (href: string, label: string) => text(label, [{ type: 'link', attrs: { href } }]);
  const body = newBody([
    { type: 'image', attrs: { src: 'data:image/png;base64,AAAA', alt: 'Whiteboard.png' } },
    { type: 'paragraph', content: [
      link('https://example.com/notes', 'Meeting notes'),
      link('https://example.com/notes', 'Repeated link'),
      link('javascript:alert(1)', 'Unsafe link'),
    ] },
  ]);
  assert.deepEqual(documentResources(body.doc), [
    { kind: 'image', name: 'Whiteboard.png', url: 'data:image/png;base64,AAAA' },
    { kind: 'link', name: 'Meeting notes', url: 'https://example.com/notes' },
  ]);
});

// A 1x1 PNG.
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const picture: RichNode = { type: 'image', attrs: { src: PIXEL, width: 50, notes: ['Move this button'] } };
const body = newBody([heading(1, 'Dashboard'), { type: 'paragraph', content: [text('Very ', [{ type: 'bold' }]), text('crowded <b>', [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }])] }, picture, table(['A', 'B'], [['1', '2|3']]), checklist([{ text: 'Do it', done: true }])]);

function store() {
  const saved = new Map<string, string>();
  const local = createLocalStore({
    storage: { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => void saved.set(k, v), removeItem: (k) => void saved.delete(k) },
    files: { save: async () => {}, url: async () => null, delete: async () => {} },
  });
  return { saved, local };
}

test('documents export as text formats without unsafe links or markup', () => {
  const html = toHtml(body, 'T');
  assert.ok(html.includes('<strong>Very </strong>') && html.includes('crowded &#60;b&#62;') && !html.includes('javascript:'));
  assert.ok(html.includes(PIXEL) && html.includes('<li>Move this button</li>') && html.includes('<th><p>A</p></th>'));
  const md = toMarkdown(body.doc, () => 'shot.png');
  assert.ok(md.includes('# Dashboard') && md.includes('**Very** ') && md.includes('![Screenshot](shot.png)') && md.includes('1. Move this button') && md.includes('| 1 | 2\\|3 |') && md.includes('- [x] Do it'));
  assert.ok(bodyText(body).includes('A | B') && bodyText(body).includes('[x] Do it'));
  const rtf = toRtf({ ...body, footer: 'Café', pageNumbers: true });
  assert.ok(rtf.startsWith('{\\rtf1') && rtf.includes('\\pngblip\\picw1\\pich1') && rtf.includes('Caf\\u233?') && rtf.includes('\\chpgn'));
  assert.equal(toCsv([['=1+1', 'a"b']]), '﻿"\'=1+1","a""b"');
});

test('saving keeps earlier versions and deleting removes their contents', async () => {
  const { local, saved } = store();
  const page = await local.insert('pages', { title: 'P' });
  const first = newBody([para('one')]);
  await local.update('pages', page.id, await savePage(local, page, first));
  const patch = await savePage(local, { ...page, versions: [] }, newBody([para('one two')]), true);
  assert.equal(patch.words, 2);
  assert.equal(patch.versions?.length, 1);
  assert.equal(bodyText(parseBody(await local.readBody(patch.versions![0].id))), 'one');
  await local.update('pages', page.id, patch);
  await local.remove('pages', page.id);
  assert.equal([...saved.keys()].filter((k) => k.startsWith('cohivra.body.')).length, 0);
});

test('minutes are built only from what was recorded, and tasks are not duplicated', () => {
  const s: Snapshot = { ...emptyWorkspace(), members: [{ id: '1', workspace_id: 'local', user_id: 'u', role: 'owner', full_name: 'Alex Lee', email: '' }] };
  const meeting = { id: 'm', title: 'Sync', starts_at: '2026-12-05T06:00:00.000Z', duration_minutes: 30, location: '', agenda: '', minutes: '', decisions: '', status: 'scheduled', attendee_ids: ['u'] } as unknown as Meeting;
  const mom = momBody(s, meeting);
  assert.ok(bodyText(mom).includes('Alex Lee') && bodyText(mom).includes('Next meeting'));
  const spoken = [heading(2, `${LIVE_TRANSCRIPT_HEADING}9:00 AM`), para('Review the checklist.')];
  const previous = newBody([para('Old draft.'), ...spoken, heading(2, 'Old section'), para('Old notes.')]).doc;
  const rebuilt = momBody(s, meeting, { previous });
  assert.deepEqual(rebuilt.doc.content, [...(mom.doc.content ?? []), ...spoken]);
  assert.deepEqual(actionItems(mom.doc, s.members), []);
  assert.equal(momState({ ...meeting, has_mom: true }), 'draft');
  assert.equal(momState({ ...meeting, has_mom: true, approved_at: 'now' }), 'done');
  const doc: RichNode = { type: 'doc', content: [heading(2, 'Action items'), checklist([{ text: 'Improve mobile layout @Alex Lee due 2026-12-12' }, { text: 'Send notes.', done: true }]), heading(2, 'Pending issues'), checklist([{ text: 'Not an action' }])] };
  const items = actionItems(doc, s.members);
  assert.deepEqual(items.map((i) => [i.title, i.assignee, i.due, i.done]), [['Improve mobile layout', 'u', '2026-12-12', false], ['Send notes.', null, null, true]]);
  const existing = [{ title: 'send notes', status: 'todo' }] as Task[];
  const plan = syncActions([...items, items[0]], existing);
  assert.equal(plan.create.length, 1);
  assert.equal(plan.finish.length, 1);
  assert.equal(actionRows(s, 'm').length, 1);
});

test('meeting times convert between time zones and export to calendars', () => {
  assert.equal(zonedToIso('2026-12-05T14:00', 'Asia/Manila'), '2026-12-05T06:00:00.000Z');
  assert.equal(zonedToIso('2026-07-01T09:00', 'America/New_York'), '2026-07-01T13:00:00.000Z');
  assert.equal(isoToZoned('2026-12-05T06:00:00.000Z', 'Asia/Manila'), '2026-12-05T14:00');
  const ics = meetingIcs(emptyWorkspace(), { id: 'm', title: 'A, B', starts_at: '2026-12-05T06:00:00.000Z', duration_minutes: 30, location: '', attendee_ids: [], reminder_minutes: 10 } as unknown as Meeting);
  assert.ok(ics.includes('DTSTART:20261205T060000Z') && ics.includes('DTEND:20261205T063000Z') && ics.includes('SUMMARY:A\\, B') && ics.includes('TRIGGER:-PT10M'));
});

test('a ticket for AI keeps screenshots beside their words, and shared pages include documents', async () => {
  const s = emptyWorkspace();
  const task = { id: 't', project_id: 'p', title: 'Fix dashboard', priority: 'high', status: 'todo', type: 'bug', assignee_id: null, due_date: null } as unknown as Task;
  const packet = ticketForAi(s, task, body);
  assert.equal(packet.pictures[0].name, 'screenshot-1.png');
  assert.ok(packet.markdown.includes('![Screenshot 1](screenshots/screenshot-1.png)') && packet.text.indexOf('crowded') < packet.text.indexOf('screenshot-1.png'));
  assert.ok(packet.html.includes(PIXEL) && packet.text.includes('Priority: High'));
  s.pages = [{ id: 'g', title: 'Doc', kind: 'doc', meeting_id: null, task_id: null } as never];
  const page = sharePage(s, { projects: [], meetings: [], references: false, pages: ['g'] }, {}, new Date(), { g: body }).join('');
  assert.ok(page.includes('Dashboard') && page.includes('img-src data:') && !page.includes('<script'));
});
