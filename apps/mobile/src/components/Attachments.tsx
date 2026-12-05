import { formatBytes } from '@cohivra/shared';
import { useWorkspace } from '@cohivra/shared/react';
import * as DocumentPicker from 'expo-document-picker';
import { useState } from 'react';
import { Alert } from 'react-native';
import { addFile, sendFile } from '../lib/files';
import { Button, Group, Heading, IconButton, Row, T } from './ui';

/** Files that belong to one ticket or meeting. */
export function Attachments({ home }: { home: { project_id: string | null; task_id?: string; meeting_id?: string } }) {
  const { data, store, insert, remove, fail, canEdit } = useWorkspace();
  const [busy, setBusy] = useState(false);
  const files = data.documents.filter((d) => (home.task_id ? d.task_id === home.task_id : d.meeting_id === home.meeting_id));
  async function attach() {
    setBusy(true);
    try {
      const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: true });
      for (const file of result.canceled ? [] : result.assets) {
        const mime = file.mimeType ?? 'application/octet-stream';
        const { path, size } = await addFile(store, 'documents', file.name, file.uri, mime);
        if (!(await insert('documents', { name: file.name, path, mime, size_bytes: size, version: 1, uploaded_by: data.userId, ...home }))) break;
      }
    } catch (e) { fail(e); }
    setBusy(false);
  }
  return (
    <>
      <Heading>Attachments</Heading>
      <Group>
        {files.map((d) => <Row key={d.id} title={d.name} subtitle={formatBytes(d.size_bytes)} onPress={() => void sendFile(store, 'documents', d.path, d.name, d.mime).catch(fail)}
          trailing={canEdit ? <IconButton icon="trash-outline" tone="danger" label={`Delete ${d.name}`} onPress={() => Alert.alert(`Delete ${d.name}?`, 'This cannot be undone.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => void remove('documents', d.id) }])} /> : undefined} />)}
      </Group>
      {!files.length && <T tone="muted">No files attached.</T>}
      {canEdit && <Button label={busy ? 'Adding…' : 'Attach files'} kind="quiet" disabled={busy} onPress={() => void attach()} />}
    </>
  );
}
