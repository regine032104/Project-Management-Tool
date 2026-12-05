import { BOARD_GROUPS, byPosition, DUE_FILTERS, filterTasks, PRIORITIES, priorityLabel, progress, space, statusColors, STATUSES, type DueFilter, type Priority, type TaskFilter, type TaskStatus } from '@cohivra/shared';
import { useWorkspace } from '@cohivra/shared/react';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, useWindowDimensions, View } from 'react-native';
import { AddLine, BoardSection, StatusBar } from '../../../components/Board';
import { Filter, FilterBar } from '../../../components/Filters';
import { TaskRow } from '../../../components/TaskRow';
import { Tickets } from '../../../components/Tickets';
import { BarButton, Button, Empty, Group, Screen, SearchField, Segmented, T } from '../../../components/ui';
import { shareWork } from '../../../lib/share';

type Params = { view?: string; board?: string; project?: string; status?: string; priority?: string; due?: string; person?: string };

const VIEWS = [{ id: 'tasks', label: 'Tasks' }, { id: 'tickets', label: 'Tickets' }];
const BOARD_VIEWS = [{ id: 'table', label: 'Table' }, { id: 'kanban', label: 'Kanban' }];

export default function Projects() {
  const { data, store, insert, fail, canEdit } = useWorkspace();
  // Filters live in the address, so Home can open this tab already narrowed down.
  const asked = useLocalSearchParams<Params>();
  const [query, setQuery] = useState('');
  const { width } = useWindowDimensions();
  const everything = asked.project === 'all';
  const project = everything ? undefined : data.projects.find((p) => p.id === asked.project) ?? data.projects[0];
  const filter: TaskFilter = {
    query, status: (asked.status ?? '') as TaskFilter['status'], priority: (asked.priority ?? '') as Priority | '',
    due: (asked.due ?? '') as DueFilter, person: asked.person ?? '',
  };
  const set = (patch: Params) => router.setParams(patch);
  const all = project ? data.tasks.filter((t) => t.project_id === project.id) : data.tasks;
  const shown = filterTasks(all, filter).sort(byPosition);
  const filtering = Object.values(filter).some(Boolean);
  const count = (n: number) => `${n} ${n === 1 ? 'task' : 'tasks'}`;

  const add = async (title: string, status: TaskStatus) =>
    !!project && !!(await insert('tasks', { project_id: project.id, title, status, assignee_id: filter.person || null, priority: filter.priority || 'medium' }));

  const tabs = <Segmented label="Show" value={asked.view === 'tickets' ? 'tickets' : 'tasks'} onChange={(view) => set({ view })} options={VIEWS} />;
  if (asked.view === 'tickets') return <><Stack.Screen options={{ headerRight: undefined }} /><Tickets tabs={tabs} /></>;

  return (
    <>
      <Stack.Screen options={{ headerRight: canEdit ? () => <BarButton label="New project" onPress={() => router.push('/new-project')} /> : undefined }} />
      <Screen>
        {tabs}
        {!data.projects.length ? (
          <>
            <Empty icon="folder-outline">Create a project to start listing your tasks.</Empty>
            {canEdit && <Button label="New project" onPress={() => router.push('/new-project')} />}
          </>
        ) : (
          <>
            <Filter plain label="Project" value={project?.id ?? 'all'} onChange={(id) => set({ project: id })} options={[{ id: 'all', label: 'All projects' }, ...data.projects.map((p) => ({ id: p.id, label: p.name }))]} />
            <Segmented label="Board view" value={asked.board === 'kanban' ? 'kanban' : 'table'} onChange={(board) => set({ board })} options={BOARD_VIEWS} />
            <SearchField label="Search tasks" value={query} onChangeText={setQuery} />
            <FilterBar active={filtering} onClear={() => { setQuery(''); set({ status: '', priority: '', due: '', person: '' }); }}>
              <Filter label="Status" value={asked.status ?? ''} onChange={(status) => set({ status })} options={[{ id: '', label: 'Any status' }, { id: 'open', label: 'Not done' }, ...STATUSES]} />
              <Filter label="Priority" value={asked.priority ?? ''} onChange={(priority) => set({ priority })} options={[{ id: '', label: 'Any priority' }, ...PRIORITIES.map((p) => ({ id: p, label: priorityLabel(p) }))]} />
              <Filter label="Due date" value={asked.due ?? ''} onChange={(due) => set({ due })} options={DUE_FILTERS} />
              {data.members.length > 1 && <Filter label="Person" value={asked.person ?? ''} onChange={(person) => set({ person })} options={[{ id: '', label: 'Anyone' }, ...data.members.map((m) => ({ id: m.user_id, label: m.full_name }))]} />}
            </FilterBar>
            <T tone="muted">{project?.description ? `${project.description} · ` : ''}{progress(all)}% done</T>
            {filtering && !shown.length ? <Empty icon="search">No tasks match these filters.</Empty> : asked.board === 'kanban' ? (
              <ScrollView horizontal keyboardShouldPersistTaps="handled" nestedScrollEnabled contentContainerStyle={{ gap: space.md, paddingBottom: space.sm }}>
                {STATUSES.map((column) => {
                  const items = shown.filter((task) => task.status === column.id);
                  return (
                    <View key={column.id} style={{ width: Math.min(320, width - space.lg * 3), gap: space.sm }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
                        <T bold>{column.label}</T><T tone="muted" size="caption">{count(items.length)}</T>
                      </View>
                      <Group edge={statusColors[column.id].bg}>
                        {items.map((task) => <TaskRow key={task.id} task={task} showProject={!project} />)}
                        {canEdit && project ? <AddLine label={`Add task to ${column.label}`} onAdd={(title) => add(title, column.id)} />
                          : !items.length && <T tone="muted" style={{ padding: space.md }}>No tasks.</T>}
                      </Group>
                    </View>
                  );
                })}
              </ScrollView>
            ) : BOARD_GROUPS.map((group) => {
              const items = shown.filter((t) => group.statuses.includes(t.status));
              if (filtering && !items.length) return null;
              return (
                <BoardSection key={`${project?.id ?? 'all'}-${group.id}`} title={group.title} color={group.color} count={count(items.length)} footer={<StatusBar tasks={items} />}>
                  {items.map((t) => <TaskRow key={t.id} task={t} showProject={!project} />)}
                  {canEdit && project ? <AddLine key="add" label="Add a task" onAdd={(title) => add(title, group.addStatus)} />
                    : !items.length && <T key="none" tone="muted" style={{ padding: 16 }}>No tasks.</T>}
                </BoardSection>
              );
            })}
            {project && <Button label="Workspace" kind="quiet" onPress={() => router.navigate({ pathname: '/meetings', params: { project: project.id, view: 'meetings' } })} />}
            {project && canEdit && <Button label="+ New meeting" kind="quiet" onPress={() => router.push({ pathname: '/new-meeting', params: { project: project.id } })} />}
            {project && <Button label="Share this project (view only)" kind="quiet" onPress={() => void shareWork(data, store, { projects: [project.id], meetings: [], references: false }, false, project.name).catch(fail)} />}
          </>
        )}
      </Screen>
    </>
  );
}
