import { emptyReference, space, type ReferenceDraft, type ReferenceType } from '@cohivra/shared';
import { useWorkspace } from '@cohivra/shared/react';
import * as DocumentPicker from 'expo-document-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, CheckRow, Chips, Group, Heading, Input, Screen, T } from '../components/ui';
import { addFile } from '../lib/files';
import { lookUp, readReferenceFile } from '../lib/importFile';

const TYPES: { id: ReferenceType; label: string }[] = [{ id: 'article', label: 'Article' }, { id: 'book', label: 'Book' }, { id: 'conference', label: 'Conference paper' }, { id: 'report', label: 'Report' }, { id: 'web', label: 'Web page' }];
const names = (text: string, by: RegExp) => text.split(by).map((x) => x.trim()).filter(Boolean);

export default function NewReference() {
  const { data, store, insert, fail } = useWorkspace();
  const [draft, setDraft] = useState<ReferenceDraft>(emptyReference);
  // Typed as plain text, so a separator can be typed without being removed straight away.
  const [authors, setAuthors] = useState('');
  const [year, setYear] = useState('');
  const [tags, setTags] = useState('');
  const [link, setLink] = useState('');
  const [many, setMany] = useState<ReferenceDraft[]>([]);
  const [file, setFile] = useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const [keep, setKeep] = useState(true);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState('');
  const set = (patch: Partial<ReferenceDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const validYear = !year || /^\d{4}$/.test(year);

  function fill(found: ReferenceDraft, note: string) {
    setMany([]);
    setDraft(found);
    setAuthors(found.authors.join('; '));
    setYear(found.year ? String(found.year) : '');
    setTags(found.tags.join(', '));
    setMessage(`Filled in. Check the details, then add it. ${note}`.trim());
  }

  async function fromLink() {
    setBusy('Reading the link…');
    setMessage('');
    try {
      setFile(null);
      fill((await lookUp(link)).reference, '');
    } catch (e) { setMessage(e instanceof Error ? e.message : 'That link could not be read.'); }
    setBusy('');
  }

  async function fromFile() {
    setMessage('');
    try {
      const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      if (result.canceled) return;
      const picked = result.assets[0];
      setBusy('Reading the file…');
      setFile(picked);
      const { list, note } = await readReferenceFile(picked.uri, picked.name);
      if (list.length > 1) { setMany(list); setMessage(`Found ${list.length} references in this file.`); }
      else fill(list[0], note);
    } catch (e) { setMessage(e instanceof Error ? e.message : 'That file could not be read.'); }
    setBusy('');
  }

  async function keepFile() {
    if (!file || !keep) return true;
    try {
      const mime = file.mimeType ?? 'application/octet-stream';
      const { path, size } = await addFile(store, 'documents', file.name, file.uri, mime);
      const previous = Math.max(0, ...data.documents.filter((d) => d.name === file.name && !d.project_id).map((d) => d.version));
      return !!(await insert('documents', { name: file.name, path, mime, size_bytes: size, version: previous + 1, uploaded_by: data.userId }));
    } catch (e) { fail(e); return false; }
  }

  async function add(list: ReferenceDraft[]) {
    setBusy('Adding…');
    if (await keepFile()) {
      let ok = true;
      for (const reference of list) if (!(ok = !!(await insert('library_references', { ...reference, title: reference.title.trim(), added_by: data.userId })))) break;
      if (ok) return router.back();
    }
    setBusy('');
  }
  const typed = (): ReferenceDraft => ({ ...draft, authors: names(authors, /;/), year: year ? Number(year) : null, tags: names(tags, /,/) });

  return (
    <Screen>
      <Card>
        <T bold size="lead">Fill in automatically</T>
        <Input label="Web link or DOI" value={link} onChangeText={setLink} autoCapitalize="none" autoCorrect={false} keyboardType="url" onSubmitEditing={() => { if (link.trim()) void fromLink(); }} />
        <Button label="Fill from link" disabled={!!busy || !link.trim()} onPress={() => void fromLink()} />
        <Button label="Choose a file from my phone" kind="quiet" disabled={!!busy} onPress={() => void fromFile()} />
        <T tone="muted" size="caption">PDF, BibTeX, RIS, text or web page files.</T>
        {!!(busy || message) && <T tone="signal">{busy || message}</T>}
      </Card>
      {file && <Group><CheckRow title="Keep a copy in Files" subtitle={file.name} checked={keep} onChange={setKeep} /></Group>}
      {many.length > 1 ? (
        <View style={{ gap: space.md }}>
          <Group>{many.map((r, i) => <View key={i} style={{ padding: space.lg }}><T>{r.title}</T></View>)}</Group>
          <Button label={`Add all ${many.length}`} disabled={!!busy} onPress={() => void add(many)} />
        </View>
      ) : (
        <>
          <Heading>Details</Heading>
          <Chips label="Type" value={draft.type} onChange={(type) => set({ type })} options={TYPES} />
          <Input label="Title" value={draft.title} onChangeText={(title) => set({ title })} multiline />
          <Input label="Authors (separate with ;)" value={authors} onChangeText={setAuthors} placeholder="Family, Given; Family, Given" multiline />
          <Input label="Year" value={year} onChangeText={setYear} keyboardType="number-pad" maxLength={4} />
          <Input label="Published in" value={draft.venue} onChangeText={(venue) => set({ venue })} />
          <Input label="DOI" value={draft.doi} onChangeText={(doi) => set({ doi })} autoCapitalize="none" autoCorrect={false} />
          <Input label="Link" value={draft.url} onChangeText={(url) => set({ url })} autoCapitalize="none" autoCorrect={false} keyboardType="url" />
          <Input label="Summary" value={draft.abstract} onChangeText={(abstract) => set({ abstract })} multiline />
          <Input label="Tags (separate with ,)" value={tags} onChangeText={setTags} autoCapitalize="none" />
          <Button label="Add reference" disabled={!!busy || !draft.title.trim() || !validYear} onPress={() => void add([typed()])} />
        </>
      )}
    </Screen>
  );
}
