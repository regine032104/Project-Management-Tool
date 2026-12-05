import { formatDate, memberName, priorityLabel, statusLabel } from './domain';
import { bodyText, bullets, checklist, countWords, escapeHtml, heading, htmlOf, images, newBody, para, parseBody, table, toMarkdown, type PageBody, type RichNode } from './richtext';
import { uuid, type CohivraStore } from './store';
import type { Page, PageKind, Snapshot, Task } from './types';

export const PAGE_KINDS: { id: PageKind; label: string }[] = [
  { id: 'doc', label: 'Document' }, { id: 'note', label: 'Note' }, { id: 'proposal', label: 'Proposal' }, { id: 'report', label: 'Report' },
  { id: 'project', label: 'Project documentation' }, { id: 'ticket', label: 'Ticket' }, { id: 'task', label: 'Task documentation' },
  { id: 'agenda', label: 'Agenda' }, { id: 'meeting_notes', label: 'Meeting notes' }, { id: 'mom', label: 'Minutes of meeting' },
];
export const kindLabel = (kind: PageKind) => PAGE_KINDS.find((k) => k.id === kind)?.label ?? 'Document';

const sections = (title: string, names: string[]): RichNode[] => [heading(1, title), ...names.flatMap((n) => [heading(2, n), para()])];

export const TEMPLATES: { id: string; label: string; kind: PageKind; body: () => PageBody }[] = [
  { id: 'blank', label: 'Blank page', kind: 'doc', body: () => newBody() },
  { id: 'note', label: 'Personal note', kind: 'note', body: () => newBody([heading(1, 'Note'), para()]) },
  { id: 'proposal', label: 'Project proposal', kind: 'proposal', body: () => newBody([...sections('Project proposal', ['Summary', 'Problem', 'Goals', 'Approach']), heading(2, 'Timeline'), table(['Step', 'Start', 'End'], [['', '', ''], ['', '', '']]), heading(2, 'Budget'), para(), heading(2, 'Risks'), bullets([])]) },
  { id: 'report', label: 'Report', kind: 'report', body: () => newBody(sections('Report', ['Summary', 'Background', 'Findings', 'Recommendations', 'Next steps'])) },
  { id: 'project', label: 'Project documentation', kind: 'project', body: () => newBody([...sections('Project documentation', ['Overview', 'Requirements', 'Decisions', 'How it works']), heading(2, 'Open items'), checklist([])]) },
  { id: 'minutes', label: 'Meeting notes', kind: 'meeting_notes', body: () => newBody([...sections('Meeting notes', ['Discussion', 'Decisions']), heading(2, 'Action items'), checklist([])]) },
];

export const ticketBody = () => newBody([para()]);

/** Tickets are tasks of this type, so they stay part of their project. */
export const isTicket = (t: Pick<Task, 'type'>) => t.type === 'bug';

export const pageSummary = (body: PageBody) => {
  const words = bodyText(body);
  return { excerpt: words.replace(/\s+/g, ' ').slice(0, 240), words: countWords(words) };
};

const VERSION_GAP = 10 * 60 * 1000;
const KEPT_VERSIONS = 30;

/**
 * Saves a document. Before overwriting, the previous contents are kept as a version when enough time has
 * passed since the last one, or when asked to.
 */
export async function savePage(store: CohivraStore, page: Page, body: PageBody, keep = false, now = new Date()): Promise<Partial<Page>> {
  const before = await store.readBody(page.id);
  const next = JSON.stringify(body);
  let versions = page.versions ?? [];
  const last = versions[0] ? Date.parse(versions[0].saved_at) : Date.parse(page.created_at);
  if (before && before !== next && (keep || now.getTime() - last >= VERSION_GAP)) {
    const id = uuid();
    await store.writeBody(id, before);
    const all = [{ id, saved_at: now.toISOString(), words: countWords(bodyText(parseBody(before))) }, ...versions];
    for (const old of all.slice(KEPT_VERSIONS)) await store.removeBody(old.id);
    versions = all.slice(0, KEPT_VERSIONS);
  }
  await store.writeBody(page.id, next);
  return { ...pageSummary(body), versions, updated_at: now.toISOString() };
}

export const loadBody = async (store: CohivraStore, id: string) => parseBody(await store.readBody(id));

export interface AiPacket { text: string; html: string; markdown: string; pictures: { name: string; data: string; original: string }[] }

const extension = (data: string) => (/^data:image\/jpe?g/i.test(data) ? 'jpg' : /^data:image\/gif/i.test(data) ? 'gif' : /^data:image\/webp/i.test(data) ? 'webp' : 'png');

/**
 * A ticket written out for an AI coding tool: instructions first, then the report in its original order,
 * with numbered screenshots beside the words that explain them.
 */
export function ticketForAi(s: Snapshot, task: Task, body: PageBody): AiPacket {
  const project = s.projects.find((p) => p.id === task.project_id)?.name ?? '';
  const comments = s.comments.filter((c) => c.task_id === task.id);
  const pictures = images(body.doc).filter((i) => i.src).map((i, n) => ({ name: `screenshot-${n + 1}.${extension(i.src)}`, data: i.src, original: i.original }));
  let n = 0;
  const numbered = (node: RichNode): RichNode => (node.type === 'image'
    ? { ...node, attrs: { ...node.attrs, alt: `Screenshot ${++n}` } }
    : node.content ? { ...node, content: node.content.map(numbered) } : node);
  const doc = numbered(body.doc);
  const intro = [
    `Task for an AI assistant: ${task.title}`,
    'Make the changes this ticket asks for. Screenshots are numbered and sit next to the text that explains them; numbered notes under a screenshot match the numbers marked on it. Do only what is asked, keep the existing look unless told otherwise, and ask about anything unclear instead of guessing.',
  ];
  const facts = [
    `Project: ${project || 'None'}`, `Priority: ${priorityLabel(task.priority)}`, `Status: ${statusLabel(task.status)}`,
    `Assigned to: ${task.assignee_id ? memberName(s, task.assignee_id) : 'Nobody yet'}`, ...(task.due_date ? [`Due: ${task.due_date}`] : []),
  ];
  const compose = (source: Parameters<typeof toMarkdown>[1]) => [
    `# ${intro[0]}`, '', intro[1], '', '## Ticket', ...facts.map((f) => `- ${f}`), '', '## Issue details and requested changes', '',
    toMarkdown(doc, source).trim(), ...(comments.length ? ['', '## Comments', ...comments.map((c) => `- ${memberName(s, c.author_id)}: ${c.body}`)] : []),
    '', '## When you finish', 'List what you changed, and anything you could not do or need confirmed.', '',
  ].join('\n');
  return {
    text: compose((_, i) => pictures[i]?.name ?? 'screenshot'),
    markdown: compose((_, i) => `screenshots/${pictures[i]?.name ?? 'screenshot'}`),
    html: `<h1>${escapeHtml(intro[0])}</h1><p>${escapeHtml(intro[1])}</p><ul>${facts.map((f) => `<li>${escapeHtml(f)}</li>`).join('')}</ul><h2>Issue details and requested changes</h2>${htmlOf(doc)}${comments.length ? `<h2>Comments</h2><ul>${comments.map((c) => `<li>${escapeHtml(`${memberName(s, c.author_id)}: ${c.body}`)}</li>`).join('')}</ul>` : ''}`,
    pictures,
  };
}

/** The whole ticket as one document, for downloading or sending to someone. */
export function ticketDocument(s: Snapshot, task: Task, body: PageBody): PageBody {
  const comments = s.comments.filter((c) => c.task_id === task.id);
  return {
    ...body,
    doc: { type: 'doc', content: [
      heading(1, task.title),
      table(['Project', 'Priority', 'Status', 'Assigned to', 'Created on', 'Due'], [[s.projects.find((p) => p.id === task.project_id)?.name ?? '', priorityLabel(task.priority), statusLabel(task.status), task.assignee_id ? memberName(s, task.assignee_id) : 'Nobody yet', formatDate(task.created_at), task.due_date ?? '']]),
      heading(2, 'Issue details and requested changes'),
      ...(body.doc.content ?? []),
      ...(comments.length ? [heading(2, 'Comments'), bullets(comments.map((c) => `${memberName(s, c.author_id)}: ${c.body}`))] : []),
    ] },
  };
}
