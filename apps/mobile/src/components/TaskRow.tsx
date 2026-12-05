import { isOverdue, memberName, PRIORITIES, priorityColors, priorityLabel, space, statusColors, statusLabel, STATUSES, type Task } from '@cohivra/shared';
import { useWorkspace } from '@cohivra/shared/react';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { openTask } from '../lib/documents';
import { OptionSheet, Pill } from './Board';
import { T, useColors } from './ui';

/** A task: tap the name to open it, or tap a colored label to change it in place. */
export function TaskRow({ task, showProject }: { task: Task; showProject?: boolean }) {
  const c = useColors();
  const { data, update, canEdit } = useWorkspace();
  const [picking, setPicking] = useState<'status' | 'priority' | null>(null);
  const about = [
    showProject && data.projects.find((p) => p.id === task.project_id)?.name,
    data.members.length > 1 && task.assignee_id && memberName(data, task.assignee_id),
  ].filter(Boolean).join(' · ');
  return (
    <View style={styles.line}>
      <Pressable accessibilityRole="button" onPress={() => openTask(task)}
        style={({ pressed }) => [styles.open, pressed && { backgroundColor: c.sunken }]}>
        <T size="lead">{task.title}</T>
        {!!about && <T size="caption" tone="muted">{about}</T>}
        {!!task.due_date && <T size="caption" tone={isOverdue(task) ? 'danger' : 'muted'} bold={isOverdue(task)}>{isOverdue(task) ? 'Overdue' : 'Due'} {task.due_date}</T>}
      </Pressable>
      <View style={styles.labels}>
        <Pill label={statusLabel(task.status)} colors={statusColors[task.status]} accessibilityLabel={`Status of ${task.title}: ${statusLabel(task.status)}`} onPress={canEdit ? () => setPicking('status') : undefined} />
        <Pill label={priorityLabel(task.priority)} colors={priorityColors[task.priority]} accessibilityLabel={`Priority of ${task.title}: ${priorityLabel(task.priority)}`} onPress={canEdit ? () => setPicking('priority') : undefined} />
      </View>
      {picking === 'status' && <OptionSheet title="Status" onClose={() => setPicking(null)} options={STATUSES.map((s) => ({ ...s, colors: statusColors[s.id] }))}
        onPick={(status) => void update('tasks', task.id, { status })} />}
      {picking === 'priority' && <OptionSheet title="Priority" onClose={() => setPicking(null)} options={PRIORITIES.map((p) => ({ id: p, label: priorityLabel(p), colors: priorityColors[p] }))}
        onPick={(priority) => void update('tasks', task.id, { priority })} />}
    </View>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingRight: space.md },
  open: { flex: 1, gap: 2, minHeight: 76, justifyContent: 'center', paddingLeft: space.md, paddingVertical: space.md },
  labels: { gap: space.xs + 2, paddingVertical: space.sm },
});
