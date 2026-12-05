import { formatDate, images, loadBody, newBody, paragraphs, PRIORITIES, priorityLabel, STATUSES, ticketBody, type Task } from '@cohivra/shared';
import { useWorkspace } from '@cohivra/shared/react';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { Attachments } from '../../components/Attachments';
import { Comments } from '../../components/Comments';
import { Filter } from '../../components/Filters';
import { Button, Card, Chips, Empty, Heading, Input, Screen, Segmented, T } from '../../components/ui';
import { toDate } from '../../lib/dates';
import { useDocument } from '../../lib/documents';

export default function TicketScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data } = useWorkspace();
  const ticket = data.tasks.find((t) => t.id === id);
  return ticket ? <Detail key={ticket.id} ticket={ticket} /> : <Screen><Empty icon="help">This ticket no longer exists.</Empty></Screen>;
}

function Detail({ ticket }: { ticket: Task }) {
  const { data, store, update, remove, fail, canEdit } = useWorkspace();
  const { open } = useDocument();
  const [title, setTitle] = useState(ticket.title);
  const [moving, setMoving] = useState(false);
  const [due, setDue] = useState(ticket.due_date ?? '');
  const [pictures, setPictures] = useState(0);
  const page = data.pages.find((p) => p.task_id === ticket.id && p.kind === 'ticket');
  const project = data.projects.find((p) => p.id === ticket.project_id);
  const set = (patch: Partial<Task>) => { if (canEdit) void update('tasks', ticket.id, patch); };
  const seed = () => (ticket.description.trim() ? newBody(paragraphs(ticket.description)) : ticketBody());

  useEffect(() => { if (page) void loadBody(store, page.id).then((b) => setPictures(images(b.doc).length), fail); }, [page, store, fail]);

  const details = () => void open(page, { title: ticket.title, kind: 'ticket', project_id: ticket.project_id, task_id: ticket.id }, seed);
  async function move(projectId: string) {
    if (projectId === ticket.project_id) return;
    setMoving(true);
    await update('tasks', ticket.id, { project_id: projectId });
    setMoving(false);
  }
  const confirmDelete = () => Alert.alert('Delete this ticket?', 'Its details and comments are deleted too. Attached files stay in Documents.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: () => void remove('tasks', ticket.id).then((ok) => { if (ok) router.back(); }) },
  ]);

  return (
    <Screen>
      <Input label="Title" value={title} editable={canEdit} onChangeText={setTitle} onEndEditing={() => { if (title.trim() && title.trim() !== ticket.title) set({ title: title.trim() }); }} />
      <T tone="muted" size="caption">Project</T>
      {canEdit && !moving && data.projects.length ? (
        <Filter plain label="Project" value={ticket.project_id} onChange={(id) => void move(id)} options={data.projects.map((p) => ({ id: p.id, label: p.name }))} />
      ) : <T>{project?.name ?? 'Project unavailable'}</T>}
      <Heading>Issue details and requested changes</Heading>
      <Card>
        <T tone={page?.excerpt ? 'ink' : 'muted'}>{page?.excerpt || ticket.description || 'Nothing written yet.'}</T>
        {!!pictures && <T tone="muted" size="caption">{pictures} {pictures === 1 ? 'screenshot' : 'screenshots'}</T>}
      </Card>
      <Button label={canEdit ? 'Write details and add screenshots' : 'Read details'} onPress={details} />
      <T tone="muted" size="caption">To download the ticket, open the details and tap the ··· button.</T>
      <Chips label="Status" value={ticket.status} onChange={(status) => set({ status })} options={STATUSES} />
      <Segmented label="Priority" value={ticket.priority} onChange={(priority) => set({ priority })} options={PRIORITIES.map((p) => ({ id: p, label: priorityLabel(p) }))} />
      {data.members.length > 1 && <Chips label="Assigned to" value={ticket.assignee_id ?? ''} onChange={(a) => set({ assignee_id: a || null })}
        options={[{ id: '', label: 'Nobody yet' }, ...data.members.map((m) => ({ id: m.user_id, label: m.full_name }))]} />}
      <T tone="muted">Created on {formatDate(ticket.created_at)}</T>
      <Input label="Due date (YYYY-MM-DD)" value={due} editable={canEdit} keyboardType="numbers-and-punctuation" onChangeText={setDue} onEndEditing={() => { if (!due) set({ due_date: null }); else if (toDate(due)) set({ due_date: due }); }} />
      {!!due && !toDate(due) && <T tone="danger" size="caption">Enter a date like 2026-12-31.</T>}
      <Attachments home={{ project_id: ticket.project_id, task_id: ticket.id }} />
      <Comments taskId={ticket.id} />
      {canEdit && <Button label="Delete ticket" kind="danger" onPress={confirmDelete} />}
    </Screen>
  );
}
