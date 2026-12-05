import { formatDateTime, meetingGroups, type Meeting } from '@cohivra/shared';
import { useWorkspace } from '@cohivra/shared/react';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { BoardSection } from '../../../components/Board';
import { Filter } from '../../../components/Filters';
import { Button, Empty, IconButton, Row, Screen, SearchField, Segmented } from '../../../components/ui';
import { WorkspaceFiles } from '../../../components/WorkspaceFiles';
import { Written } from '../../../components/Written';

type Shown = 'all' | 'attended';
const open = (id: string) => router.push({ pathname: '/meeting/[id]', params: { id } });

type Section = 'meetings' | 'documents' | 'files';
const SECTIONS: { id: Section; label: string }[] = [
  { id: 'meetings', label: 'Meetings' }, { id: 'documents', label: 'Documents' }, { id: 'files', label: 'Files' },
];

export default function MeetingsAndDocuments() {
  const { data } = useWorkspace();
  const asked = useLocalSearchParams<{ view?: string; project?: string }>();
  const view = SECTIONS.find((s) => s.id === asked.view)?.id ?? 'meetings';
  const project = data.projects.find((p) => p.id === asked.project)?.id ?? '';
  const controls = (
    <>
      <Segmented label="View" options={SECTIONS} value={view} onChange={(next) => router.setParams({ view: next })} />
      {!!data.projects.length && <Filter plain label="Project" value={project} onChange={(id) => router.setParams({ project: id })}
        options={[{ id: '', label: 'All projects' }, ...data.projects.map((p) => ({ id: p.id, label: p.name }))]} />}
    </>
  );

  if (view === 'files') return <WorkspaceFiles project={project} controls={controls} />;
  if (view === 'documents') return <Written project={project} controls={controls} />;
  return <Meetings project={project} controls={controls} />;
}

function Meetings({ project, controls }: { project: string; controls: ReactNode }) {
  const { data, canEdit } = useWorkspace();
  const [shown, setShown] = useState<Shown>('all');
  const [query, setQuery] = useState('');
  const matches = (m: Meeting) => (!project || m.project_id === project)
    && [m.title, m.description, m.location, m.agenda, m.minutes, m.decisions, m.transcript, ...data.pages.filter((p) => p.meeting_id === m.id).map((p) => p.excerpt)]
      .join(' ').toLowerCase().includes(query.trim().toLowerCase());
  const filtering = !!(query || project);
  const listed = (shown === 'attended' ? data.meetings.filter((m) => m.attendee_ids.includes(data.userId)) : data.meetings).filter(matches);
  const groups = meetingGroups(listed).filter((g) => (shown === 'attended' ? g.id === 'past' : (g.id !== 'cancelled' || g.meetings.length) && (!filtering || g.meetings.length)));
  const lastOpenGroup = groups.findLast((group) => group.id !== 'cancelled')?.id;
  const add = () => router.push({ pathname: '/new-meeting', params: { project } });
  const row = (m: Meeting) => <Row key={m.id} title={m.title} subtitle={formatDateTime(m.starts_at)} onPress={() => open(m.id)} />;

  return (
    <>
      <Stack.Screen options={{ headerRight: canEdit ? () => <IconButton icon="add" label="New meeting" onPress={add} /> : undefined }} />
      <Screen>
        {controls}
        <SearchField label="Search meetings and notes" value={query} onChangeText={setQuery} />
        <Segmented label="Show" value={shown} onChange={setShown} options={[{ id: 'all', label: 'All' }, { id: 'attended', label: 'I attended' }]} />
        {!listed.length ? (
          <Empty icon="calendar-outline">{filtering ? 'No meetings match these filters.' : shown === 'all' ? 'No meetings yet. Add one to record it and write its minutes.' : 'No past meetings list you as an attendee.'}</Empty>
        ) : groups.map((g) => (
          <BoardSection key={`${shown}-${g.id}`} title={g.title} color={g.color} count={`${g.meetings.length}`} closed={g.id === 'cancelled'}
            footer={canEdit && shown === 'all' && g.id === lastOpenGroup ? <Button label="+ Add meeting" kind="quiet" onPress={add} /> : undefined}>
            {g.meetings.map(row)}
          </BoardSection>
        ))}
      </Screen>
    </>
  );
}
