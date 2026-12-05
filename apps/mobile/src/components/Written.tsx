import { documentProject, formatDateTime, isTicket, kindLabel, PAGE_KINDS, TEMPLATES, type PageKind } from '@cohivra/shared';
import { useWorkspace } from '@cohivra/shared/react';
import { router, Stack } from 'expo-router';
import { useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { openDocument, pickDocument, useDocument } from '../lib/documents';
import { archiveDocument } from '../lib/files';
import { OptionSheet } from './Board';
import Converter, { type Job, type JobResult } from './Converter';
import { Filter, FilterBar } from './Filters';
import { Empty, Group, IconButton, IconTile, Row, Screen, SearchField, T } from './ui';

/** Documents written in Cohivra, with templates and Word import. */
export function Written({ controls, project }: { controls: ReactNode; project: string }) {
  const { data, fail, canEdit, store, insert } = useWorkspace();
  const { create } = useDocument();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<PageKind | ''>('');
  const [adding, setAdding] = useState(false);
  const [job, setJob] = useState<Job | null>(null);
  const [note, setNote] = useState('');
  const originalFile = useRef<NonNullable<Awaited<ReturnType<typeof pickDocument>>> | null>(null);
  const tickets = new Set(data.tasks.filter(isTicket).map((t) => t.id));
  const filtering = !!(query || kind || project);
  const shown = data.pages
    .filter((p) => !(p.task_id && tickets.has(p.task_id)) && (!kind || p.kind === kind) && (!project || documentProject(p, data.meetings) === project) && `${p.title} ${p.excerpt}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const withMinutes = new Set(data.pages.filter((p) => p.kind === 'mom').map((p) => p.meeting_id));
  const missing = canEdit && (!kind || kind === 'mom') ? data.meetings.filter((m) => !withMinutes.has(m.id)
    && (!project || m.project_id === project) && `minutes ${m.title}`.toLowerCase().includes(query.trim().toLowerCase())) : [];

  async function start(choice: string) {
    if (choice === 'import') {
      // The menu has to finish closing before iPhone can open the file list.
      await new Promise((r) => setTimeout(r, 400));
      try {
        const file = await pickDocument();
        if (file) {
          originalFile.current = file;
          setNote(`Opening ${file.name}…`);
          setJob({ key: Date.now(), kind: 'import', name: file.name, base64: file.base64 });
        }
      } catch (e) { fail(e); }
      return;
    }
    const template = TEMPLATES.find((t) => t.id === choice)!;
    const page = await create({ title: template.id === 'blank' ? 'Untitled document' : template.label, kind: template.kind, project_id: project || null }, template.body());
    if (page) openDocument(page.id);
  }
  async function imported(result: JobResult) {
    setJob(null);
    const file = originalFile.current;
    originalFile.current = null;
    setNote(result.imported?.notes.join(' ') ?? '');
    if (!result.imported) return fail(new Error(result.error ?? 'That file could not be opened.'));
    const page = await create({ title: result.imported.title, kind: 'doc', project_id: project || null }, result.imported.body);
    if (page) {
      if (file) {
        try { await insert('documents', await archiveDocument(store, data, file, project || null)); } catch (error) { fail(error); }
      }
      openDocument(page.id);
    }
  }

  return (
    <>
      <Stack.Screen options={{ headerRight: canEdit ? () => (job ? <ActivityIndicator /> : <IconButton icon="add" label="New document" onPress={() => setAdding(true)} />) : undefined }} />
      <Screen>
        {controls}
        <SearchField label="Search documents" value={query} onChangeText={setQuery} />
        <FilterBar active={!!(query || kind)} onClear={() => { setQuery(''); setKind(''); }}>
          <Filter label="Type" value={kind} onChange={setKind} options={[{ id: '', label: 'All types' }, ...PAGE_KINDS.filter((k) => k.id !== 'ticket')]} />
        </FilterBar>
        {!!note && <T tone="accent" size="caption">{note}</T>}
        <Group>
          {shown.map((p) => <Row key={p.id} leading={<IconTile name="document-text-outline" />} title={p.title}
            subtitle={[kindLabel(p.kind), data.projects.find((x) => x.id === p.project_id)?.name, formatDateTime(p.updated_at)].filter(Boolean).join(' · ')}
            onPress={() => openDocument(p.id)} />)}
          {missing.map((m) => <Row key={m.id} leading={<IconTile name="document-text-outline" />} title={`Minutes: ${m.title}`}
            subtitle={`Ready to create · ${formatDateTime(m.starts_at)}`} onPress={() => router.push({ pathname: '/document/minutes/[id]', params: { id: m.id } })} />)}
        </Group>
        {!shown.length && !missing.length && <Empty icon="document-text-outline">{filtering ? 'No documents match.' : 'No documents yet. Tap + to start one or open a Word file.'}</Empty>}
      </Screen>
      {job && <View style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}><Converter job={job} onDone={imported} dom={{ style: { width: 1, height: 1 } }} /></View>}
      {adding && <OptionSheet title="New document" onClose={() => setAdding(false)} onPick={(x) => void start(x)}
        options={[...TEMPLATES.map((t) => ({ id: t.id, label: t.label })), { id: 'import', label: 'Import Word, text or web file' }]} />}
    </>
  );
}
