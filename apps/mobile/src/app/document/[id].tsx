import type { Format } from '@cohivra/editor';
import { formatDateTime, isTicket, kindLabel, loadBody, savePage, space, ticketDocument, type Page, type PageBody } from '@cohivra/shared';
import { useWorkspace } from '@cohivra/shared/react';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, KeyboardAvoidingView, Platform, useColorScheme, View } from 'react-native';
import { OptionSheet } from '../../components/Board';
import Converter, { type Job, type JobResult } from '../../components/Converter';
import EditorDom from '../../components/EditorDom';
import { Transcript } from '../../components/MeetingNotes';
import { Recorder } from '../../components/Recorder';
import { Button, Empty, IconButton, Input, Screen, Segmented, T, useColors } from '../../components/ui';
import { openDocument, pickPictures, shareFile, useDocument } from '../../lib/documents';
import { shareWork } from '../../lib/share';
import { useTheme } from '../../lib/theme';

const FORMATS: { id: Format; label: string }[] = [
  { id: 'docx', label: 'Word (.docx)' }, { id: 'pdf', label: 'PDF (.pdf)' }, { id: 'odt', label: 'OpenDocument (.odt)' }, { id: 'rtf', label: 'Rich Text (.rtf)' },
  { id: 'html', label: 'Web page (.html)' }, { id: 'md', label: 'Markdown (.md)' }, { id: 'txt', label: 'Words only (.txt)' }, { id: 'json', label: 'Data (.json)' },
];

export default function DocumentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data } = useWorkspace();
  const page = data.pages.find((p) => p.id === id);
  return page ? <Detail key={page.id} page={page} /> : <Screen><Empty icon="document-outline">This document no longer exists.</Empty></Screen>;
}

type Sheet = 'menu' | 'formats' | 'versions' | null;

function Detail({ page }: { page: Page }) {
  const { data, store, update, remove, fail, canEdit, error, dismissError } = useWorkspace();
  const { create } = useDocument();
  const c = useColors();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const { accent } = useTheme();
  const [opened, setOpened] = useState<{ key: number; body: PageBody } | null>(null);
  const [incoming, setIncoming] = useState<{ key: number; src: string } | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [section, setSection] = useState<'minutes' | 'recordings'>('minutes');
  const [recording, setRecording] = useState(false);
  const task = data.tasks.find((t) => t.id === page.task_id);
  const ticket = task && isTicket(task) ? task : undefined;
  const meeting = data.meetings.find((m) => m.id === page.meeting_id);
  const minutesMeeting = page.kind === 'mom' ? meeting : undefined;
  const locked = page.kind === 'mom' && !!meeting?.approved_at;
  const editable = canEdit && !locked;

  const live = useRef({ body: null as PageBody | null, dirty: false, page, gone: false });
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef({ store, update, fail });
  useEffect(() => {
    latest.current = { store, update, fail };
    if (page.updated_at >= live.current.page.updated_at) live.current.page = page;
  });

  function save(keep = false): Promise<unknown> {
    queue.current = queue.current.then(async () => {
      const now = live.current;
      clearTimeout(timer.current);
      if (now.gone || !now.body || (!now.dirty && !keep)) return;
      now.dirty = false;
      try {
        const patch = await savePage(latest.current.store, now.page, now.body, keep);
        if (!(await latest.current.update('pages', now.page.id, patch))) now.dirty = true;
        else now.page = { ...now.page, ...patch } as Page;
      } catch (e) { now.dirty = true; latest.current.fail(e); }
    });
    return queue.current;
  }

  useEffect(() => {
    let current = true;
    loadBody(latest.current.store, page.id).then((body) => { if (!current) return; live.current.body = body; setOpened({ key: 0, body }); }, (e) => latest.current.fail(e));
    // Leaving the screen or the app saves whatever is waiting.
    const sub = AppState.addEventListener('change', (state) => { if (state !== 'active') void save(); });
    return () => { current = false; sub.remove(); void save(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function changed(body: PageBody) {
    live.current.body = body;
    live.current.dirty = true;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), 800);
  }

  async function addPictures() {
    try {
      // Inserted one at a time, so each keeps its own place in the text.
      for (const src of await pickPictures()) {
        setIncoming((x) => ({ key: (x?.key ?? 0) + 1, src }));
        await new Promise((r) => setTimeout(r, 350));
      }
    } catch (e) { fail(e); }
  }
  async function done(result: JobResult) {
    setJob(null);
    setNote('');
    if (result.error || !result.file) return fail(new Error(result.error ?? 'That file could not be made. Try another format.'));
    await shareFile(result.file.name, result.file.mime, result.file.base64, 'base64').catch(fail);
  }
  async function restore(versionId: string) {
    try {
      const body = await loadBody(store, versionId);
      await save();
      live.current.body = body;
      live.current.dirty = true;
      setOpened((o) => ({ key: (o?.key ?? 0) + 1, body }));
      await save(true);
    } catch (e) { fail(e); }
  }
  async function menu(choice: string) {
    if (choice === 'download') return setSheet('formats');
    if (choice === 'versions') { await save(); return setSheet('versions'); }
    // The menu has to finish closing before iPhone can open another sheet.
    await new Promise((r) => setTimeout(r, 400));
    if (choice === 'picture') return addPictures();
    if (choice === 'rename') return setName(page.title);
    if (!live.current.body) return;
    if (choice === 'share') { await save(); return shareWork(await store.load(), store, { projects: [], meetings: [], references: false, pages: [page.id] }, false, page.title).catch(fail); }
    if (choice === 'duplicate') {
      const copy = await create({ title: `${page.title} (copy)`, kind: page.meeting_id || ticket ? 'doc' : page.kind, project_id: page.project_id }, live.current.body);
      if (copy) { router.back(); openDocument(copy.id); }
      return;
    }
    if (choice === 'delete') Alert.alert(`Delete “${page.title}”?`, 'Its earlier versions are deleted too.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => { live.current.gone = true; void remove('pages', page.id).then((ok) => { if (ok) router.back(); }); } },
    ]);
  }

  const options = [
    { id: 'download', label: ticket ? 'Download' : 'Download or send' },
    ...(!ticket ? [{ id: 'share', label: 'Send view-only page' }] : []),
    ...(editable ? [{ id: 'picture', label: 'Add screenshots from Photos' }] : []),
    ...(!ticket ? [{ id: 'versions', label: 'Earlier versions' }] : []),
    ...(canEdit ? [{ id: 'rename', label: 'Rename' }, { id: 'duplicate', label: 'Duplicate' }, { id: 'delete', label: 'Delete' }] : []),
  ];
  const versions = data.pages.find((p) => p.id === page.id)?.versions ?? [];

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.canvas }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={96}>
      <Stack.Screen options={{
        title: ticket ? 'Ticket details' : kindLabel(page.kind),
        headerRight: () => (
          <View style={{ flexDirection: 'row' }}>
            {editable && <IconButton icon="image-outline" label="Add screenshots" onPress={() => void addPictures()} />}
            <IconButton icon="ellipsis-horizontal-circle" label="Document options" onPress={() => setSheet('menu')} />
          </View>
        ),
      }} />
      <View style={{ paddingHorizontal: space.lg, paddingBottom: space.sm, gap: space.xs }}>
        {name === null ? <T bold size="lead">{page.title}</T> : (
          <>
            <Input label="Title" value={name} onChangeText={setName} autoFocus />
            <Button label="Save title" kind="quiet" onPress={() => { if (name.trim()) void update('pages', page.id, { title: name.trim() }); setName(null); }} />
          </>
        )}
        {locked && <T tone="signal" size="caption">Approved minutes are locked. Reopen them in Minutes options.</T>}
        {minutesMeeting && <View style={{ gap: space.xs }}>
          <Segmented label="Meeting minutes" value={section} onChange={setSection} options={[{ id: 'minutes', label: 'Minutes' }, { id: 'recordings', label: 'Recordings' }]} />
          <Button label="Minutes options" kind="quiet" disabled={recording} onPress={() => {
            void save().then(() => router.replace({ pathname: '/document/minutes/[id]', params: { id: minutesMeeting.id } }));
          }} />
        </View>}
        {!!note && <T tone="accent" size="caption">{note}</T>}
        {!!error && <Button label={`${error} (tap to dismiss)`} kind="danger" onPress={dismissError} />}
      </View>
      <View style={{ flex: 1, display: section === 'minutes' ? 'flex' : 'none' }}>
        {opened ? (
          <EditorDom key={opened.key} initial={opened.body} scheme={scheme} accent={accent} editable={editable} incoming={incoming} onChange={changed} showWordCount={!ticket}
            placeholder={ticket ? 'Add screenshots, then write what should change under each one.' : 'Start writing'}
            dom={{ style: { flex: 1 } }} />
        ) : <T tone="muted" style={{ padding: space.lg }}>Opening the document…</T>}
      </View>
      {minutesMeeting && <View style={{ flex: 1, display: section === 'recordings' ? 'flex' : 'none' }}>
        <Screen>
          <Recorder meetingId={minutesMeeting.id} onActiveChange={setRecording} readOnly={locked} />
          <Transcript meeting={minutesMeeting} readOnly={locked} />
        </Screen>
      </View>}
      {job && <View style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}><Converter job={job} onDone={done} dom={{ style: { width: 1, height: 1 } }} /></View>}
      {sheet === 'menu' && <OptionSheet title="Document" options={options} onPick={(x) => void menu(x)} onClose={() => setSheet((s) => (s === 'menu' ? null : s))} />}
      {sheet === 'formats' && <OptionSheet title="Choose a format" options={FORMATS} onClose={() => setSheet(null)}
        onPick={(format) => { if (live.current.body) { setNote('Preparing the file…'); setJob({ key: Date.now(), kind: 'export', format, title: page.title, body: ticket ? ticketDocument(data, ticket, live.current.body) : live.current.body }); } }} />}
      {sheet === 'versions' && <OptionSheet title={versions.length ? 'Restore an earlier version' : 'No earlier versions yet'} onClose={() => setSheet(null)}
        options={versions.map((v) => ({ id: v.id, label: `${formatDateTime(v.saved_at)} · ${v.words} words` }))}
        onPick={(v) => { if (editable) setTimeout(() => Alert.alert('Restore this version?', 'What is here now is kept as a version.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Restore', onPress: () => void restore(v) }]), 400); }} />}
    </KeyboardAvoidingView>
  );
}
