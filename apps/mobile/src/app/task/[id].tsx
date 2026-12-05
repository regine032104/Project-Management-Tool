import { isTicket, newBody, paragraphs, PRIORITIES, priorityLabel, STATUSES, type Task } from '@cohivra/shared';
import { useWorkspace } from '@cohivra/shared/react';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';
import { Comments } from '../../components/Comments';
import { Button, Chips, Empty, Input, Screen, Segmented, T } from '../../components/ui';
import { toDate } from '../../lib/dates';
import { useDocument } from '../../lib/documents';

export default function TaskScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data } = useWorkspace();
  const task = data.tasks.find((t) => t.id === id);
  if (task && isTicket(task)) return <Redirect href={{ pathname: '/ticket/[id]', params: { id: task.id } }} />;
  return task ? <Detail key={task.id} task={task} /> : <Screen><Empty icon="help">This task no longer exists.</Empty></Screen>;
}

function Detail({ task }: { task: Task }) {
  const { data, update, remove, canEdit } = useWorkspace();
  const { open } = useDocument();
  const [edits, setEdits] = useState<Partial<Task>>({});
  const page = data.pages.find((p) => p.task_id === task.id && p.kind === 'task');
  const write = () => void open(page, { title: task.title, kind: 'task', project_id: task.project_id, task_id: task.id }, () => newBody(task.description.trim() ? paragraphs(task.description) : undefined));
  const value = { ...task, ...edits };
  const set = (patch: Partial<Task>) => { if (canEdit) setEdits({ ...edits, ...patch }); };
  const dirty = Object.keys(edits).length > 0;
  const badDate = !!value.due_date && !toDate(value.due_date);

  const confirmDelete = () => Alert.alert('Delete this task?', 'Its comments are deleted too.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: () => void remove('tasks', task.id).then((ok) => { if (ok) router.back(); }) },
  ]);

  return (
    <Screen>
      <T tone="muted">{data.projects.find((p) => p.id === task.project_id)?.name}</T>
      <Input label="Title" value={value.title} editable={canEdit} onChangeText={(title) => set({ title })} />
      <Input label="Details" multiline value={value.description} editable={canEdit} onChangeText={(description) => set({ description })} />
      <Chips label="Status" value={value.status} onChange={(status) => set({ status })} options={STATUSES} />
      <Segmented label="Priority" value={value.priority} onChange={(priority) => set({ priority })} options={PRIORITIES.map((p) => ({ id: p, label: priorityLabel(p) }))} />
      <Input label="Due date (YYYY-MM-DD)" value={value.due_date ?? ''} editable={canEdit} keyboardType="numbers-and-punctuation" onChangeText={(due) => set({ due_date: due || null })} />
      {badDate && <T tone="danger" size="caption">Enter a date like 2026-12-31.</T>}
      {data.members.length > 1 && <Chips label="Assigned to" value={value.assignee_id ?? ''} onChange={(a) => set({ assignee_id: a || null })}
        options={[{ id: '', label: 'Nobody yet' }, ...data.members.map((m) => ({ id: m.user_id, label: m.full_name }))]} />}
      {canEdit && <Button label={dirty ? 'Save changes' : 'Saved'} disabled={!dirty || !value.title.trim() || badDate} onPress={() => void update('tasks', task.id, edits).then((ok) => { if (ok) setEdits({}); })} />}
      {(canEdit || page) && <Button label={page ? 'Open documentation' : 'Write documentation'} kind="quiet" onPress={write} />}
      {canEdit && <Button label="Turn into a ticket" kind="quiet" onPress={() => void update('tasks', task.id, { ...edits, type: 'bug' })} />}
      <Comments taskId={task.id} />
      {canEdit && <Button label="Delete task" kind="danger" onPress={confirmDelete} />}
    </Screen>
  );
}
