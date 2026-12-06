import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACCENTS, addSampleData, archivedProjects, BOARD_GROUPS, createLocalStore, dashboard, doesTask, emptyWorkspace, filterTasks, findDoi, formatCitation, formatDuration, fromCrossref, fromHtml, fromPdfBytes, lookupLink, meetingGroups, minutesOfMeeting, momState, PAGE_KINDS, palette, parseBibTeX, parseReferenceList, positionFor, projectKey, recordingFileName, removeSampleData, safeFileName, safeUrl, seed, sharePage, themeColors, toBibTeX, type AccentName, type FetchedPage } from '../src/index';

const ref = seed().library_references[0];

test('APA and IEEE citations', () => {
  assert.equal(formatCitation(ref, 'apa'), 'Shannon, C. E. (1948). A mathematical theory of communication. Bell System Technical Journal, 27(3), 379-423. https://doi.org/10.1002/j.1538-7305.1948.tb01338.x');
  assert.equal(formatCitation(ref, 'ieee'), 'C. E. Shannon, "A mathematical theory of communication," Bell System Technical Journal, vol. 27, no. 3, pp. 379-423, 1948, doi: 10.1002/j.1538-7305.1948.tb01338.x.');
});

test('BibTeX round trip', () => {
  const [back] = parseBibTeX(toBibTeX([ref]));
  assert.equal(back.title, ref.title);
  assert.deepEqual(back.authors, ref.authors);
  assert.equal(back.year, 1948);
  assert.equal(back.pages, '379-423');
  assert.equal(back.type, 'article');
});

test('BibTeX handles nested braces, quotes, bare values and several entries', () => {
  const list = parseBibTeX('@book{a, title = {The {TeX} book}, author="Knuth, Donald E.", year = 1984}\n@misc{b,title={Two}}');
  assert.equal(list.length, 2);
  assert.equal(list[0].title, 'The TeX book');
  assert.equal(list[0].year, 1984);
});

test('only the person doing a task writes its work; with nobody assigned anyone can', () => {
  const task = (assignee_id: string | null) => ({ assignee_id }) as Parameters<typeof doesTask>[0];
  assert.equal(doesTask(task(null), 'me'), true);
  assert.equal(doesTask(task('me'), 'me'), true);
  assert.equal(doesTask(task('john'), 'me'), false);
});

test('card positions land between neighbours', () => {
  const column = seed().tasks.slice(0, 3);
  assert.equal(positionFor(column, 'x', 't-2'), 1.5);
  assert.equal(positionFor(column, 'x', 't-1'), 0.5);
  assert.equal(positionFor(column, 'x'), 4);
});

test('project keys are valid and unique', () => {
  for (const name of ['Field study', '2024 plan', 'é', '']) assert.match(projectKey(name, []), /^[A-Z][A-Z0-9]{1,9}$/);
  assert.equal(projectKey('Field study', ['FIELD']), 'FIELD2');
});

function memory() {
  const saved = new Map<string, string>();
  const files = new Map<string, unknown>();
  return {
    saved, files,
    options: {
      storage: { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v), removeItem: (k: string) => void saved.delete(k) },
      files: { save: async (p: string, d: unknown) => void files.set(p, d), url: async (p: string) => (files.has(p) ? p : null), delete: async (p: string) => void files.delete(p) },
    },
  };
}

test('the personal store starts empty, numbers tasks and persists', async () => {
  const { options } = memory();
  assert.deepEqual((await createLocalStore(options).load()).projects, []);
  const store = createLocalStore(options);
  const project = await store.insert('projects', { name: 'Home', key: 'HOME' });
  const [first, second] = await Promise.all([store.insert('tasks', { project_id: project.id, title: 'A' }), store.insert('tasks', { project_id: project.id, title: 'B' })]);
  assert.deepEqual([first.number, second.number], [1, 2]);
  await store.update('tasks', first.id, { status: 'done' });
  assert.equal((await createLocalStore(options).load()).tasks.find((t) => t.id === first.id)?.status, 'done');
});

test('moving a ticket assigns a destination number and keeps its details, files and comments', async () => {
  const { options } = memory();
  const store = createLocalStore(options);
  const from = await store.insert('projects', { name: 'General', key: 'GEN' });
  const to = await store.insert('projects', { name: 'Tanaw', key: 'TAN' });
  const sprint = await store.insert('sprints', { project_id: from.id, name: 'QA' });
  const ticket = await store.insert('tasks', { project_id: from.id, sprint_id: sprint.id, title: 'QA UI/UX' });
  await store.insert('tasks', { project_id: to.id, title: 'Existing ticket', position: 10 });
  const page = await store.insert('pages', { project_id: from.id, task_id: ticket.id, kind: 'ticket' });
  await store.writeBody(page.id, 'QA steps');
  await store.insert('documents', { project_id: from.id, task_id: ticket.id, name: 'Screenshot.png' });
  await store.insert('comments', { task_id: ticket.id, body: 'Ready to review' });

  await assert.rejects(store.update('tasks', ticket.id, { project_id: 'missing' }), /project no longer exists/);
  await store.update('tasks', ticket.id, { project_id: to.id });
  const lateUpload = await store.insert('documents', { project_id: from.id, task_id: ticket.id, name: 'Late upload.png' });
  const state = await store.load();
  assert.deepEqual(state.tasks.find((t) => t.id === ticket.id), { ...ticket, project_id: to.id, sprint_id: null, number: 2, position: 11 });
  assert.equal(state.pages[0].project_id, to.id);
  assert.equal(await store.readBody(page.id), 'QA steps');
  assert.deepEqual(state.documents.map((d) => d.project_id), [to.id, to.id]);
  assert.equal(lateUpload.project_id, to.id);
  assert.equal(state.comments[0].task_id, ticket.id);
  assert.equal((await store.insert('tasks', { project_id: from.id, title: 'Another ticket' })).number, 2);
});

test('the personal store rejects duplicate project names on creation and rename', async () => {
  const { options } = memory();
  const store = createLocalStore(options);
  const existing = store.insert('projects', { name: 'Field Study', key: 'FIELD' });
  const duplicate = store.insert('projects', { name: '  field STUDY  ', key: 'FIELD2' });
  const [original] = await Promise.all([existing, assert.rejects(duplicate, /project with that name already exists/)]);
  const other = await store.insert('projects', { name: 'Planning', key: 'PLAN' });
  await assert.rejects(store.update('projects', other.id, { name: 'FIELD STUDY' }), /project with that name already exists/);
  await store.update('projects', original.id, { name: 'Field study' });
  assert.deepEqual((await store.load()).projects.map(({ name }) => name), ['Field study', 'Planning']);
});

test('removing a meeting removes its recording files, and long text is kept whole', async () => {
  const { options, files } = memory();
  const store = createLocalStore(options);
  const long = 'word '.repeat(200_000);
  const meeting = await store.insert('meetings', { title: 'Long', minutes: long });
  const path = await store.upload('recordings', 'a.m4a', new ArrayBuffer(1), 'audio/mp4');
  await store.insert('recordings', { meeting_id: meeting.id, path });
  assert.equal((await store.load()).meetings[0].minutes.length, long.length);
  assert.equal(files.size, 1);
  await store.remove('meetings', meeting.id);
  assert.equal(files.size, 0);
  assert.equal((await store.load()).recordings.length, 0);
});

test('unreadable saved data is reported, not replaced', async () => {
  const { options, saved } = memory();
  saved.set('cohivra.local.v1', '{oops');
  await assert.rejects(createLocalStore(options).load(), /could not be read/);
});

test('dashboard and minutes reflect the data', () => {
  const s = seed();
  assert.equal(dashboard(s).overdue, 1);
  assert.equal(dashboard(s).upcoming.length, 1);
  assert.match(minutesOfMeeting(s, 'mt-2'), /Run a pilot before recruiting/);
});

test('unsafe names and links are rejected', () => {
  assert.equal(safeFileName('../../etc/passwd'), 'etc-passwd');
  assert.equal(safeUrl('javascript:alert(1)'), null);
});

test('minutes status follows what was written and whether the meeting was held', () => {
  assert.equal(momState({ minutes: ' ', decisions: '', status: 'held' }), 'missing');
  assert.equal(momState({ minutes: 'Talked', decisions: '', status: 'scheduled' }), 'draft');
  assert.equal(momState({ minutes: '', decisions: 'Go', status: 'held' }), 'done');
});

test('meetings group into upcoming, past and cancelled', () => {
  const [upcoming, past, cancelled] = meetingGroups(seed().meetings);
  assert.deepEqual([upcoming.meetings.map((m) => m.id), past.meetings.map((m) => m.id), cancelled.meetings.length], [['mt-1'], ['mt-2'], 0]);
});

test('project groups cover every status once', () => {
  assert.deepEqual(BOARD_GROUPS.flatMap((g) => g.statuses).sort(), ['backlog', 'done', 'in_progress', 'in_review', 'todo']);
});

test('task filters combine', () => {
  const s = seed();
  assert.deepEqual(filterTasks(s.tasks, { due: 'overdue' }).map((t) => t.number), [3]);
  assert.deepEqual(filterTasks(s.tasks, { status: 'open', priority: 'urgent' }).map((t) => t.number), [5]);
  assert.deepEqual(filterTasks(s.tasks, { query: 'consent', status: 'open' }), []);
  assert.equal(filterTasks(s.tasks, {}).length, s.tasks.length);
});

test('long recordings and file names read well', () => {
  assert.equal(formatDuration(3 * 3600 + 5), '3:00:05');
  assert.match(recordingFileName('Weekly sync!', new Date(2026, 11, 5, 14, 30).toISOString(), 'audio/mp4'), /^weekly-sync-2026-12-05-1430\.m4a$/);
});

test('references are read from RIS, web pages, PDFs and the DOI registry', async () => {
  const [ris] = parseReferenceList('TY  - JOUR\r\nTI  - A title\r\nAU  - Doe, Jane\r\nAU  - Roe, Sam\r\nPY  - 2020/05\r\nJO  - Journal\r\nSP  - 1\r\nEP  - 9\r\nER  - \r\n');
  assert.deepEqual([ris.type, ris.title, ris.authors.length, ris.year, ris.pages], ['article', 'A title', 2, 2020, '1-9']);
  assert.equal(findDoi('see https://doi.org/10.1000/xyz(1).'), '10.1000/xyz(1)');
  const page = fromHtml('<html><head><title>Fallback</title><meta name="citation_title" content="Real &amp; true"><meta content=\'Doe, Jane\' name=citation_author><meta name="citation_author" content="Doe, Jane"><meta property="article:published_time" content="2021-02-03"></head></html>', 'https://www.example.org/a');
  assert.deepEqual([page.title, page.authors, page.year, page.venue], ['Real & true', ['Doe, Jane'], 2021, 'example.org']);
  const pdf = fromPdfBytes(new TextEncoder().encode('<dc:title><rdf:Alt><rdf:li xml:lang="x-default">Study</rdf:li></rdf:Alt></dc:title><prism:doi>10.1000/abc</prism:doi>'), 'x.pdf');
  assert.deepEqual([pdf.title, pdf.doi, pdf.type], ['Study', '10.1000/abc', 'article']);
  assert.equal(fromCrossref({ type: 'journal-article', title: ['T'], author: [{ given: 'A', family: 'B' }], issued: { 'date-parts': [[1999]] } }).authors[0], 'B, A');
  const asked: string[] = [];
  const fetchPage = async (url: string): Promise<FetchedPage> => {
    asked.push(url);
    return { url, contentType: 'application/json', text: async () => JSON.stringify({ message: { title: ['From registry'], DOI: '10.1000/abc' } }), bytes: async () => new Uint8Array() };
  };
  assert.equal((await lookupLink('doi:10.1000/abc', fetchPage)).reference.title, 'From registry');
  assert.deepEqual(asked, ['https://api.crossref.org/works/10.1000%2Fabc']);
});

test('the shared copy shows only what was chosen and cannot run scripts', () => {
  const s = seed();
  s.projects[0].name = '<script>alert(1)</script>';
  const html = sharePage(s, { projects: ['p-1'], meetings: [], references: false }).join('');
  assert.ok(!html.includes('<script'));
  assert.ok(html.includes('&#60;script'));
  assert.ok(html.includes("default-src 'none'"));
  assert.ok(!html.includes('Minutes of meeting') && !html.includes('Shannon'));
});

test('every color theme keeps text readable', () => {
  const light = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const ratio = (x: string, y: string) => { const [hi, lo] = [light(x), light(y)].sort((p, q) => q - p); return (hi! + 0.05) / (lo! + 0.05); };
  for (const scheme of Object.keys(palette) as (keyof typeof palette)[]) for (const name of Object.keys(ACCENTS) as AccentName[]) {
    const c = themeColors(scheme, name);
    for (const [fg, bg] of [[c.accentInk, c.accent], [c.accent, c.surface], [c.accent, c.canvas], [c.accent, c.accentSoft], [c.ink, c.canvas], [c.muted, c.sunken]]) {
      assert.ok(ratio(fg!, bg!) >= 4.5, `${scheme} ${name} ${fg} on ${bg}: ${ratio(fg!, bg!).toFixed(2)}`);
    }
  }
});

test('an empty personal workspace has one owner', () => {
  assert.equal(emptyWorkspace().members[0].role, 'owner');
  assert.equal(dashboard(emptyWorkspace()).open, 0);
});

test('minutes of meeting list the recordings', () => {
  const data = seed();
  data.recordings.push({ id: 'rec', workspace_id: 'demo-ws', meeting_id: 'mt-2', path: 'x', mime: 'audio/webm', duration_seconds: 65, size_bytes: 1, created_by: 'you', created_at: data.meetings[1].created_at });
  assert.match(minutesOfMeeting(data, 'mt-2'), /RECORDINGS\n- .*1:05, recorded by You/);
});

test('sample data fills every kind of document, links work to its people, and it can be taken out again', async () => {
  const { options, saved, files } = memory();
  const store = createLocalStore(options);
  const made = await addSampleData(store);
  const s = await store.load();
  assert.equal(s.projects.length, 2);
  assert.ok(s.members.length >= 5);
  const kinds = new Set(s.pages.map((p) => p.kind));
  for (const kind of PAGE_KINDS) assert.ok(kinds.has(kind.id), `no ${kind.id} document`);
  // Every document has text, and every task document points at a real task.
  for (const page of s.pages) {
    assert.ok(saved.get(`cohivra.body.${page.id}`), `${page.title} has no body`);
    if (page.task_id) assert.ok(s.tasks.some((t) => t.id === page.task_id));
    if (page.meeting_id) assert.ok(s.meetings.some((m) => m.id === page.meeting_id));
  }
  assert.ok(s.tasks.some((t) => t.type === 'bug') && s.tasks.some((t) => t.meeting_id), 'tickets and meeting action items');
  assert.deepEqual([...new Set(s.meetings.map((m) => m.status))].sort(), ['cancelled', 'held', 'scheduled']);
  assert.ok(s.meetings.some((m) => m.approved_at) && s.meetings.some((m) => m.has_mom && !m.approved_at));
  assert.equal(s.recordings.length, 1);
  assert.ok(s.documents.length >= 4 && s.library_references.length >= 5 && s.sprints.length === 3);
  // A document someone else is writing carries comments on highlighted words.
  const commented = s.pages.filter((p) => saved.get(`cohivra.body.${p.id}`)?.includes('"comments"'));
  assert.ok(commented.length >= 2);
  await assert.rejects(addSampleData(store), /already here/);

  await removeSampleData(store, made);
  const after = await store.load();
  for (const table of ['projects', 'sprints', 'tasks', 'comments', 'meetings', 'recordings', 'documents', 'library_references', 'pages'] as const) assert.equal(after[table].length, 0, table);
  assert.equal(files.size, 0);
  assert.deepEqual([...saved.keys()].filter((k) => k.startsWith('cohivra.body.')), []);
});

test("a project is archived once it has tasks and all of them are done, and comes back when one reopens", () => {
  const project = (id: string) => ({ id, workspace_id: "w", key: id, name: id, description: "", created_at: "" });
  const task = (id: string, project_id: string, status: "done" | "todo") => ({ id, project_id, status }) as never;
  const projects = [project("a"), project("b"), project("c")];
  const tasks = [task("1", "a", "done"), task("2", "a", "done"), task("3", "b", "done"), task("4", "b", "todo")];
  // "a" is finished, "b" still has work, "c" has no tasks yet.
  assert.deepEqual([...archivedProjects({ projects, tasks })], ["a"]);
  tasks.push(task("5", "a", "todo"));
  assert.deepEqual([...archivedProjects({ projects, tasks })], []);
});
