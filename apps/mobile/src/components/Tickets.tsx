import { isTicket, memberName, PRIORITIES, priorityColors, priorityLabel, projectKey, space, statusColors, statusLabel, STATUSES, type Priority, type TaskStatus } from '@cohivra/shared';
import { useWorkspace } from '@cohivra/shared/react';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { AddLine, Pill } from './Board';
import { Filter, FilterBar } from './Filters';
import { Empty, Group, Row, Screen, SearchField } from './ui';

export function Tickets({ tabs }: { tabs: ReactNode }) {
  const { data, insert, canEdit } = useWorkspace();
  const [query, setQuery] = useState('');
  const [project, setProject] = useState('');
  const [status, setStatus] = useState<TaskStatus | 'open' | ''>('open');
  const [priority, setPriority] = useState<Priority | ''>('');
  const filtering = !!(query || project || priority || status !== 'open');
  const shown = data.tasks
    .filter((t) => isTicket(t) && (!project || t.project_id === project) && (!priority || t.priority === priority)
      && (!status || (status === 'open' ? t.status !== 'done' : t.status === status))
      && `${t.title} ${data.pages.find((p) => p.task_id === t.id)?.excerpt ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const open = (id: string) => router.push({ pathname: '/ticket/[id]', params: { id } });

  async function add(title: string) {
    // A first ticket should not require setting up a project beforehand.
    const projectId = project || data.projects[0]?.id || (await insert('projects', { name: 'General', key: projectKey('General', []) }))?.id;
    const ticket = projectId ? await insert('tasks', { project_id: projectId, title, type: 'bug' }) : null;
    if (ticket) open(ticket.id);
    return !!ticket;
  }

  return (
    <Screen>
      {tabs}
      <SearchField label="Search tickets" value={query} onChangeText={setQuery} />
      <FilterBar active={filtering} onClear={() => { setQuery(''); setProject(''); setStatus('open'); setPriority(''); }}>
        {!!data.projects.length && <Filter label="Project" value={project} onChange={setProject} options={[{ id: '', label: 'All projects' }, ...data.projects.map((p) => ({ id: p.id, label: p.name }))]} />}
        <Filter plain label="Status" value={status} onChange={setStatus} options={[{ id: 'open', label: 'Not done' }, { id: '', label: 'Any status' }, ...STATUSES]} />
        <Filter label="Priority" value={priority} onChange={setPriority} options={[{ id: '', label: 'Any priority' }, ...PRIORITIES.map((p) => ({ id: p, label: priorityLabel(p) }))]} />
      </FilterBar>
      {canEdit && <Group><AddLine label="Add a ticket" onAdd={add} /></Group>}
      <Group>
        {shown.map((t) => (
          <Row key={t.id} title={t.title} subtitle={[data.projects.find((p) => p.id === t.project_id)?.name, t.assignee_id && memberName(data, t.assignee_id)].filter(Boolean).join(' · ')} onPress={() => open(t.id)}
            trailing={<View style={{ gap: space.xs, paddingRight: space.md, paddingVertical: space.sm }}><Pill label={statusLabel(t.status)} colors={statusColors[t.status]} /><Pill label={priorityLabel(t.priority)} colors={priorityColors[t.priority]} /></View>} />
        ))}
      </Group>
      {!shown.length && <Empty icon="pricetag-outline">{filtering ? 'No tickets match these filters.' : 'No open tickets. Add one to report a problem or ask for a change.'}</Empty>}
    </Screen>
  );
}
