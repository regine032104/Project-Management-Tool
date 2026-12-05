import { documentProject, FILE_KINDS, fileKind, formatBytes, formatDuration, linksOfMeeting, loadDocumentResources, recordingFileName, type ContentResource, type DocumentFile, type FileKind } from '@cohivra/shared';
import { useWorkspace } from '@cohivra/shared/react';
import * as DocumentPicker from 'expo-document-picker';
import { router, Stack } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Linking } from 'react-native';
import { Filter, FilterBar } from './Filters';
import { Empty, Group, IconButton, IconTile, Row, Screen, SearchField, T, type IconName } from './ui';
import { RecordingRow } from './Recorder';
import { shareFile } from '../lib/documents';
import { archiveDocument, sendFile } from '../lib/files';

const ICONS: Record<FileKind, IconName> = { pdf: 'document-text-outline', document: 'document-outline', sheet: 'grid-outline', slides: 'easel-outline', image: 'image-outline', media: 'play-circle-outline', other: 'attach-outline' };

export function WorkspaceFiles({ controls, project }: { controls: ReactNode; project: string }) {
  const { data, store, insert, remove, fail, canEdit } = useWorkspace();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<FileKind | 'link' | ''>('');
  const [busy, setBusy] = useState(false);
  const [index, setIndex] = useState<(Awaited<ReturnType<typeof loadDocumentResources>> & { project: string }) | null>(null);
  const inspect = !kind || kind === 'image' || kind === 'link';
  const { pages, meetings } = data;
  useEffect(() => {
    if (!inspect) return;
    let active = true;
    const visible = project ? pages.filter((page) => documentProject(page, meetings) === project) : pages;
    void loadDocumentResources(store, visible).then((result) => { if (active) setIndex({ ...result, project }); }, fail);
    return () => { active = false; };
  }, [fail, inspect, meetings, pages, project, store]);

  const filtering = !!(query || kind || project);
  const needle = query.trim().toLowerCase();
  const matches = (value: string) => value.toLowerCase().includes(needle);
  const meetingById = new Map(meetings.map((meeting) => [meeting.id, meeting]));
  const shown = data.documents
    .filter((d) => {
      const meeting = d.meeting_id ? meetingById.get(d.meeting_id) : undefined;
      return matches(d.name) && (!kind || fileKind(d.name, d.mime) === kind) && (!project || (meeting ? meeting.project_id : d.project_id) === project);
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const recordings = !kind || kind === 'media' ? data.recordings.flatMap((recording) => {
    const meeting = meetingById.get(recording.meeting_id);
    const name = recordingFileName(meeting?.title ?? 'Meeting', recording.created_at, recording.mime);
    return (!project || meeting?.project_id === project) && (matches(name) || matches(meeting?.title ?? '')) ? [{ recording, meeting, name }] : [];
  }) : [];
  const embedded = inspect ? (index?.resources ?? []).filter((item) => !project || documentProject(item.page, meetings) === project)
    .map((item) => ({ ...item, source: item.page.title })) : [];
  const linked = !kind || kind === 'link' ? meetings.filter((meeting) => !project || meeting.project_id === project)
    .flatMap((meeting) => linksOfMeeting(meeting).map((item, i) => ({ ...item, id: `${meeting.id}-${i}`, source: 'Meeting' }))) : [];
  const resources = [...embedded, ...linked].filter((item) => (!kind || item.kind === kind)
    && (matches(item.name) || matches(item.source) || (item.kind === 'link' && matches(item.url))));
  const loading = inspect && index?.project !== project;

  function openResource(item: ContentResource) {
    const image = /^data:(image\/([a-z]+));base64,(.+)$/is.exec(item.url);
    if (!image) return Linking.openURL(item.url);
    const extension = image[2].toLowerCase().replace('jpeg', 'jpg');
    const name = item.name.toLowerCase().endsWith(`.${extension}`) ? item.name : `${item.name}.${extension}`;
    return shareFile(name, image[1], image[3], 'base64');
  }

  async function upload() {
    setBusy(true);
    try {
      const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: true });
      const versions = new Map<string, number>();
      for (const file of result.canceled ? [] : result.assets) {
        const saved = await insert('documents', await archiveDocument(store, data, file, project || null, versions.get(file.name)));
        if (!saved) break;
        versions.set(file.name, saved.version);
      }
    } catch (e) { fail(e); }
    setBusy(false);
  }
  const confirmDelete = (d: DocumentFile) => Alert.alert(`Delete ${d.name}?`, 'This cannot be undone.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: () => void remove('documents', d.id) },
  ]);
  const projectName = (id: string | null) => data.projects.find((p) => p.id === id)?.name;

  return (
    <>
      <Stack.Screen options={{ headerRight: canEdit ? () => (busy ? <ActivityIndicator /> : <IconButton icon="add" label="Add files" onPress={() => void upload()} />) : undefined }} />
      <Screen>
        {controls}
        <SearchField label="Search files" value={query} onChangeText={setQuery} />
        <FilterBar active={!!(query || kind)} onClear={() => { setQuery(''); setKind(''); }}>
          <Filter label="Type" value={kind} onChange={setKind} options={[{ id: '', label: 'All types' }, ...FILE_KINDS, { id: 'link', label: 'Links' }]} />
        </FilterBar>
        <Group>
          {shown.map((d) => (
            <Row key={d.id} leading={<IconTile name={ICONS[fileKind(d.name, d.mime)]} />} title={d.name}
              subtitle={[formatBytes(d.size_bytes), d.version > 1 && `version ${d.version}`, projectName(d.project_id)].filter(Boolean).join(' · ')}
              onPress={() => void sendFile(store, 'documents', d.path, d.name, d.mime).catch(fail)}
              trailing={canEdit ? <IconButton icon="trash-outline" tone="danger" label={`Delete ${d.name}`} onPress={() => confirmDelete(d)} /> : undefined} />
          ))}
        </Group>
        {!!recordings.length && <Group>{recordings.map(({ recording, meeting, name }) => (
          <RecordingRow key={recording.id} recording={recording} title={name} subtitle={formatDuration(recording.duration_seconds)}
            onPress={meeting ? () => router.push({ pathname: '/document/minutes/[id]', params: { id: meeting.id } }) : undefined} />
        ))}</Group>}
        {!!resources.length && <Group>{resources.map((item) => <Row key={item.id} title={item.name} subtitle={item.source}
          leading={<IconTile name={item.kind === 'image' ? 'image-outline' : 'link-outline'} />}
          onPress={() => void openResource(item).catch(fail)} />)}</Group>}
        {loading && <T tone="muted">Checking documents for images and links…</T>}
        {inspect && !!index?.failures.length && <T tone="signal">Some documents could not be checked for images and links.</T>}
        {!loading && !shown.length && !recordings.length && !resources.length && <Empty icon="document-text-outline">
          {filtering ? 'No files match these filters.' : 'No files yet.'}
        </Empty>}
      </Screen>
    </>
  );
}
