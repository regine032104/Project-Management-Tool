import Ionicons from '@expo/vector-icons/Ionicons';
import { dashboard, formatDateTime, progress, radius, space } from '@cohivra/shared';
import { useWorkspace } from '@cohivra/shared/react';
import { router, Stack } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { TaskRow } from '../../../components/TaskRow';
import { Button, Empty, Group, Heading, IconButton, Row, Screen, selectionHaptic, T, useColors, type IconName } from '../../../components/ui';

/** Opens the Projects tab narrowed to what was tapped. Every filter is set, so none lingers from before. */
const showTasks = (patch: { project?: string; status?: string; due?: string }) =>
  router.navigate({ pathname: '/tasks', params: { project: 'all', status: '', priority: '', due: '', person: '', ...patch } });

export default function Home() {
  const c = useColors();
  const { data, canEdit } = useWorkspace();
  const d = dashboard(data);
  const stats: [string, number, IconName, string, string, () => void][] = [
    ['Open', d.open, 'file-tray-full', c.accent, c.accentInk, () => showTasks({ status: 'open' })],
    ['Overdue', d.overdue, 'alert', d.overdue ? c.danger : c.sunken, d.overdue ? c.surface : c.muted, () => showTasks({ due: 'overdue' })],
    ['Done', d.done, 'checkmark', c.accentSoft, c.accent, () => showTasks({ status: 'done' })],
  ];
  return (
    <>
      <Stack.Screen options={{ headerRight: () => <IconButton icon="settings-outline" label="Settings" onPress={() => router.push('/settings')} /> }} />
      <Screen>
        <T tone="muted" size="lead">{data.workspace.name}</T>
        <View style={styles.stats}>
          {stats.map(([label, n, icon, tint, ink, onPress]) => (
            <Pressable key={label} accessibilityRole="button" accessibilityLabel={`${label} tasks: ${n}`} onPress={() => { selectionHaptic(); onPress(); }}
              style={({ pressed }) => [styles.stat, { backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 }]}>
              <View style={styles.statTop}>
                <View style={[styles.dot, { backgroundColor: tint }]}><Ionicons name={icon} size={18} color={ink} /></View>
                <T size="title" tone={label === 'Overdue' && n ? 'danger' : 'ink'} style={styles.count}>{n}</T>
              </View>
              <T tone="muted" bold>{label}</T>
            </Pressable>
          ))}
        </View>
        {!data.projects.length ? (
          <>
            <Empty icon="folder-outline">Welcome. Create your first project to start.</Empty>
            {canEdit && <Button label="New project" onPress={() => router.push('/new-project')} />}
          </>
        ) : (
          <>
            <Heading>To do next</Heading>
            <Group>{d.next.slice(0, 6).map((t) => <TaskRow key={t.id} task={t} showProject />)}</Group>
            {!d.next.length && <Empty icon="checkmark">Nothing left to do.</Empty>}
          </>
        )}
        <Heading>Coming meetings</Heading>
        <Group>
          {d.upcoming.slice(0, 5).map((m) => (
            <Row key={m.id} title={m.title} subtitle={`${formatDateTime(m.starts_at)}${m.location ? ` · ${m.location}` : ''}`} onPress={() => router.push({ pathname: '/meeting/[id]', params: { id: m.id } })} />
          ))}
        </Group>
        {!d.upcoming.length && <Empty icon="calendar-outline">No meetings planned.</Empty>}
        {!!data.projects.length && <Heading>Project progress</Heading>}
        <Group>
          {data.projects.map((p) => {
            const tasks = data.tasks.filter((t) => t.project_id === p.id);
            return <Row key={p.id} title={p.name} subtitle={`${progress(tasks)}% done · ${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}`} onPress={() => showTasks({ project: p.id })} />;
          })}
        </Group>
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  stats: { flexDirection: 'row', gap: space.sm },
  stat: { flex: 1, gap: space.sm, padding: space.md, borderRadius: radius.lg, borderCurve: 'continuous' },
  statTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  dot: { width: 34, height: 34, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  count: { fontWeight: '700', fontVariant: ['tabular-nums'] },
});
