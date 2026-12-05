import { formatDateTime, memberName, statusLabel } from './domain';
import { bullets, checklist, heading, newBody, para, paragraphs, plainText, table, type PageBody, type RichNode } from './richtext';
import type { Meeting, MeetingMode, Snapshot, Task } from './types';

export const MEETING_MODES: { id: MeetingMode; label: string }[] = [{ id: 'online', label: 'Online' }, { id: 'in_person', label: 'In person' }, { id: 'hybrid', label: 'Hybrid' }];
export const REMINDERS = [{ id: '0', label: 'No reminder' }, { id: '10', label: '10 minutes before' }, { id: '30', label: '30 minutes before' }, { id: '60', label: '1 hour before' }, { id: '1440', label: '1 day before' }];
export const CONSENT_NOTICE = 'Everyone in this meeting must know it is being recorded and agree to it. Follow the recording rules that apply to you.';
export const LIVE_TRANSCRIPT_HEADING = 'Live transcript · ';

export const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

function offsetAt(utc: number, zone: string): number {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(new Date(utc)).map((p) => [p.type, p.value]));
  return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute, +parts.second) - Math.floor(utc / 1000) * 1000;
}

/** "2026-12-05T14:30" as read on a clock in `zone`, turned into an exact moment. */
export function zonedToIso(local: string, zone: string): string {
  const wall = Date.parse(`${local}:00Z`);
  if (Number.isNaN(wall)) throw new Error('Enter a valid date and time.');
  const first = wall - offsetAt(wall, zone);
  return new Date(wall - offsetAt(first, zone)).toISOString();
}

/** The reverse: the clock reading in `zone`, in the form a date-time field expects. */
export function isoToZoned(iso: string, zone: string): string {
  const at = Date.parse(iso);
  return new Date(at + offsetAt(at, zone)).toISOString().slice(0, 16);
}

export function meetingWhen(m: Meeting): string {
  const zone = m.time_zone;
  if (!zone || zone === localZone()) return formatDateTime(m.starts_at);
  return `${new Date(m.starts_at).toLocaleString(undefined, { timeZone: zone, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} (${zone})`;
}

const place = (m: Meeting) => [MEETING_MODES.find((x) => x.id === m.mode)?.label, m.location, m.video_link].filter(Boolean).join(' · ');
const names = (s: Snapshot, ids: string[] = []) => ids.map((id) => memberName(s, id)).join(', ');

function topicsBlock(s: Snapshot, m: Meeting): RichNode[] {
  const topics = m.topics ?? [];
  if (!topics.length) return [];
  return [table(['Topic', 'Led by', 'Minutes'], topics.map((t) => [t.title, t.leader_id ? memberName(s, t.leader_id) : '', t.minutes ? String(t.minutes) : '']))];
}

export function agendaBody(s: Snapshot, m: Meeting): PageBody {
  return newBody([
    heading(1, `Agenda: ${m.title}`),
    para(`${meetingWhen(m)} · ${m.duration_minutes} minutes${place(m) ? ` · ${place(m)}` : ''}`),
    ...(m.description ? paragraphs(m.description) : []),
    heading(2, 'Topics'),
    ...(m.topics?.length ? topicsBlock(s, m) : [bullets([], 'orderedList')]),
    heading(2, 'Preparation'),
    ...(m.agenda ? paragraphs(m.agenda) : [para()]),
  ]);
}

export function notesBody(m: Meeting): PageBody {
  return newBody([
    heading(1, `Meeting notes: ${m.title}`),
    ...(m.minutes ? paragraphs(m.minutes) : [para()]),
    ...(m.decisions ? [heading(2, 'Decisions'), ...paragraphs(m.decisions)] : []),
  ]);
}

/**
 * A minutes document filled only with what has been recorded. Nothing is guessed: a part with no
 * information is left blank for a person to write. Every section can be edited, moved or removed.
 */
export function momBody(s: Snapshot, m: Meeting, sources: { agenda?: RichNode; notes?: RichNode; previous?: RichNode } = {}): PageBody {
  const actions = s.tasks.filter((t) => t.meeting_id === m.id);
  const section = (title: string, ...content: RichNode[]) => [heading(2, title), ...(content.length ? content : [para()])];
  const text = (value: string) => (value.trim() ? paragraphs(value) : []);
  // Copied sections keep their pictures and formatting, without repeating the document's own title.
  const copy = (doc?: RichNode) => (doc?.content ?? []).filter((n, i) => !(i === 0 && n.type === 'heading' && n.attrs?.level === 1) && (n.type !== 'paragraph' || !!n.content?.length));
  const agenda = copy(sources.agenda);
  const notes = copy(sources.notes);
  const responsible = actions.filter((t) => t.assignee_id);
  const dated = actions.filter((t) => t.due_date);
  const transcripts: RichNode[] = [];
  let inTranscript = false;
  for (const block of sources.previous?.content ?? []) {
    if (block.type === 'heading' && Number(block.attrs?.level) <= 2) inTranscript = plainText(block).startsWith(LIVE_TRANSCRIPT_HEADING);
    if (inTranscript) transcripts.push(block);
  }
  return newBody([
    heading(1, 'Minutes of Meeting'),
    ...section('Meeting title', para(m.title)),
    ...section('Date and time', para(`${meetingWhen(m)} · ${m.duration_minutes} minutes`)),
    ...section('Location or platform', ...text(place(m))),
    ...section('Organizer', ...text(m.organizer_id ? memberName(s, m.organizer_id) : '')),
    ...section('Attendees', ...text(names(s, m.attendee_ids))),
    ...section('Absent members', ...text(names(s, m.absent_ids))),
    ...section('Agenda', ...(agenda.length ? agenda : [...topicsBlock(s, m), ...text(m.agenda)])),
    ...section('Topics discussed', ...(m.topics?.length ? [bullets(m.topics.map((t) => t.title))] : [])),
    ...section('Key discussion points', ...(notes.length ? notes : text(m.minutes))),
    ...section('Decisions made', ...(notes.length ? [] : text(m.decisions))),
    ...section('Action items', checklist(actions.map((t) => ({ text: actionLine(s, t), done: t.status === 'done' })))),
    ...section('Assigned responsibilities', ...(responsible.length ? [bullets(responsible.map((t) => `${memberName(s, t.assignee_id)}: ${t.title}`))] : [])),
    ...section('Deadlines', ...(dated.length ? [bullets(dated.map((t) => `${t.due_date}: ${t.title}`))] : [])),
    ...section('Pending issues'),
    ...section('Next meeting'),
    ...section('Additional notes'),
    ...transcripts,
  ]);
}

const actionLine = (s: Snapshot, t: Task) => [t.title, t.assignee_id ? `@${memberName(s, t.assignee_id)}` : '', t.due_date ? `due ${t.due_date}` : ''].filter(Boolean).join(' ');

export interface ActionItem { title: string; done: boolean; assignee: string | null; due: string | null }

/** Reads the lines under any "Action items" heading. "@Name" assigns and "due 2026-12-31" sets a deadline. */
export function actionItems(doc: RichNode, members: Snapshot['members'] = []): ActionItem[] {
  const found: ActionItem[] = [];
  const byLength = [...members].sort((a, b) => b.full_name.length - a.full_name.length);
  const read = (line: string, done: boolean) => {
    let title = line.replace(/\s+/g, ' ').trim();
    const due = /\bdue:?\s+(\d{4}-\d{2}-\d{2})\b/i.exec(title);
    if (due) title = title.replace(due[0], '');
    const person = byLength.find((m) => title.toLowerCase().includes(`@${m.full_name.toLowerCase()}`));
    if (person) title = title.slice(0, title.toLowerCase().indexOf(`@${person.full_name.toLowerCase()}`)) + title.slice(title.toLowerCase().indexOf(`@${person.full_name.toLowerCase()}`) + person.full_name.length + 1);
    title = title.replace(/\s+/g, ' ').replace(/^[\s,;:(–-]+|[\s,;:(–-]+$/g, '');
    if (title) found.push({ title, done, assignee: person?.user_id ?? null, due: due?.[1] ?? null });
  };
  let level = 0;
  for (const node of doc.content ?? []) {
    if (node.type === 'heading') {
      const depth = Number(node.attrs?.level) || 1;
      if (/action items?/i.test(plainText(node))) level = depth;
      else if (depth <= level) level = 0;
      continue;
    }
    if (!level) continue;
    if (['taskList', 'bulletList', 'orderedList'].includes(node.type)) {
      for (const item of node.content ?? []) read(plainText(item.content?.[0] ?? item), item.attrs?.checked === true);
    } else if (node.type === 'table') {
      for (const row of (node.content ?? []).slice(1)) read(plainText(row.content?.[0] ?? row), false);
    }
  }
  return found;
}

const same = (title: string) => title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** What must change so the meeting's tasks match its minutes, without ever creating the same task twice. */
export function syncActions(items: ActionItem[], tasks: Task[]) {
  const known = new Map(tasks.map((t) => [same(t.title), t]));
  const create: ActionItem[] = [];
  const finish: Task[] = [];
  for (const item of items) {
    const key = same(item.title);
    const task = known.get(key);
    if (task) { if (item.done && task.status !== 'done') finish.push(task); }
    else if (!create.some((x) => same(x.title) === key)) create.push(item);
  }
  return { create, finish };
}

/** A request for an AI tool to draft minutes, with firm instructions not to invent anything. */
export function momPrompt(s: Snapshot, m: Meeting, notes: string): string {
  return [
    'Draft minutes of meeting from the material below.',
    '',
    'Rules:',
    '- Use only what the material says. Do not invent decisions, commitments, attendees, owners or deadlines.',
    '- Where something is missing or unclear, write "[Needs review]" and say what is missing.',
    '- Sections: Summary, Key discussion points, Decisions made, Action items (with owner and deadline only if stated), Follow-up tasks, Pending issues.',
    '',
    `Meeting: ${m.title}`,
    `When: ${meetingWhen(m)} (${m.duration_minutes} minutes)`,
    `Place: ${place(m) || 'Not stated'}`,
    `Attendees: ${names(s, m.attendee_ids) || 'Not stated'}`,
    `Absent: ${names(s, m.absent_ids) || 'Not stated'}`,
    '',
    'NOTES AND AGENDA',
    notes.trim() || 'None written.',
    '',
    'TRANSCRIPT',
    m.transcript?.trim() || 'No transcript.',
  ].join('\n');
}

const icsText = (value: string) => value.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
const icsDate = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');

/** A calendar file that Google Calendar, Outlook and Apple Calendar can open, with a reminder. */
export function meetingIcs(s: Snapshot, m: Meeting, now = new Date()): string {
  const start = Date.parse(m.starts_at);
  const reminder = m.reminder_minutes ?? 0;
  const about = [m.description, m.video_link && `Join: ${m.video_link}`, `Participants: ${names(s, m.attendee_ids) || 'none listed'}`].filter(Boolean).join('\n');
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Cohivra//EN', 'BEGIN:VEVENT',
    `UID:${m.id}@cohivra`, `DTSTAMP:${icsDate(now.getTime())}`, `DTSTART:${icsDate(start)}`, `DTEND:${icsDate(start + m.duration_minutes * 60000)}`,
    `SUMMARY:${icsText(m.title)}`, `DESCRIPTION:${icsText(about)}`,
    ...(m.location || m.video_link ? [`LOCATION:${icsText(m.location || m.video_link || '')}`] : []),
    ...(reminder ? ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(m.title)}`, `TRIGGER:-PT${reminder}M`, 'END:VALARM'] : []),
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
}

export const actionRows = (s: Snapshot, meetingId: string): string[][] => [
  ['Action item', 'Person', 'Due', 'Status'],
  ...s.tasks.filter((t) => t.meeting_id === meetingId).map((t) => [t.title, t.assignee_id ? memberName(s, t.assignee_id) : '', t.due_date ?? '', statusLabel(t.status)]),
];

export const attendanceRows = (s: Snapshot, m: Meeting): string[][] => [
  ['Person', 'Attendance'],
  ...s.members.filter((x) => m.attendee_ids.includes(x.user_id) || m.absent_ids?.includes(x.user_id))
    .map((x) => [x.full_name, m.attendee_ids.includes(x.user_id) ? 'Attended' : 'Absent']),
];
