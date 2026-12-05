import { agendaBody, notesBody, projectKey, type Meeting, type PageBody, type PageKind } from '@cohivra/shared';
import { useWorkspace } from '@cohivra/shared/react';
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { useDocument } from '../lib/documents';
import { AddLine } from './Board';
import { TaskRow } from './TaskRow';
import { Button, Card, CheckRow, Group, Heading, Input, T } from './ui';

/** A meeting's agenda or notes: a preview, and a button that opens the full editor. */
function MeetingPage({ meeting, kind, heading, label, empty, seed }: { meeting: Meeting; kind: PageKind; heading: string; label: string; empty: string; seed: () => PageBody }) {
  const { data, canEdit } = useWorkspace();
  const { open } = useDocument();
  const page = data.pages.find((p) => p.meeting_id === meeting.id && p.kind === kind);
  return (
    <>
      <Heading>{heading}</Heading>
      <Card><T tone={page?.excerpt ? 'ink' : 'muted'}>{page?.excerpt || empty}</T></Card>
      {(canEdit || page) && <Button label={page ? `Open ${label}` : `Write ${label}`} onPress={() => void open(page, { title: `${heading}: ${meeting.title}`, kind, project_id: meeting.project_id, meeting_id: meeting.id }, seed)} />}
    </>
  );
}

export function Agenda({ meeting }: { meeting: Meeting }) {
  const { data } = useWorkspace();
  return <MeetingPage meeting={meeting} kind="agenda" heading="Agenda" label="agenda" empty="Nothing written yet. It starts with the topics saved in Details." seed={() => agendaBody(data, meeting)} />;
}

export function Notes({ meeting }: { meeting: Meeting }) {
  const { data, insert, canEdit } = useWorkspace();
  const [unfinished, setUnfinished] = useState(false);
  const all = data.tasks.filter((t) => t.meeting_id === meeting.id);
  const items = unfinished ? all.filter((t) => t.status !== 'done') : all;
  async function add(title: string) {
    // A first action item should not require setting up a project beforehand.
    const projectId = meeting.project_id ?? data.projects[0]?.id ?? (await insert('projects', { name: 'General', key: projectKey('General', []) }))?.id;
    return !!projectId && !!(await insert('tasks', { title, project_id: projectId, meeting_id: meeting.id }));
  }
  return (
    <>
      <MeetingPage meeting={meeting} kind="meeting_notes" heading="Notes" label="notes" empty="Write what is said and decided. Screenshots can be added too." seed={() => notesBody(meeting)} />
      <Heading>Action items</Heading>
      {all.some((t) => t.status === 'done') && <Group><CheckRow title="Unfinished only" checked={unfinished} onChange={setUnfinished} /></Group>}
      <Group>
        {items.map((t) => <TaskRow key={t.id} task={t} />)}
        {canEdit && <AddLine key="add" label="Add an action item" onAdd={add} />}
      </Group>
      {!items.length && <T tone="muted">{all.length ? 'Everything is done.' : 'No action items yet.'}</T>}
      <T tone="muted" size="caption">Tap an action item to set who does it and by when, or to turn it into a ticket.</T>
    </>
  );
}

export function Transcript({ meeting, readOnly }: { meeting: Meeting; readOnly?: boolean }) {
  const { update, fail, canEdit } = useWorkspace();
  const [text, setText] = useState(meeting.transcript ?? '');
  const [copied, setCopied] = useState(false);
  const dirty = text !== (meeting.transcript ?? '');
  return (
    <>
      <Input label="Transcript notes" multiline value={text} editable={canEdit && !readOnly} placeholder="Paste or type a transcript here." onChangeText={(next) => { setText(next); setCopied(false); }} />
      {canEdit && !readOnly && <Button label={dirty ? 'Save transcript' : 'Saved'} disabled={!dirty} onPress={() => void update('meetings', meeting.id, { transcript: text })} />}
      {!!text.trim() && <Button label={copied ? 'Copied' : 'Copy transcript'} kind="quiet" onPress={() => void Clipboard.setStringAsync(text).then(() => setCopied(true), fail)} />}
    </>
  );
}
