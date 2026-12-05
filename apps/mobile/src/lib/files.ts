import { safeFileName, type Bucket, type CohivraStore, type Snapshot } from '@cohivra/shared';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Linking } from 'react-native';

export const readFile = (uri: string): Promise<ArrayBuffer> => new File(uri).arrayBuffer();

/** Saves a picked or recorded file. On this phone it is copied, so its size does not matter to memory. */
export async function addFile(store: CohivraStore, bucket: Bucket, name: string, uri: string, mime: string) {
  const local = store.mode === 'local';
  const bytes = local ? new ArrayBuffer(0) : await readFile(uri);
  const size = local ? new File(uri).size : bytes.byteLength;
  const path = await store.upload(bucket, name, bytes, mime, uri);
  return { path, size };
}

export async function archiveDocument(store: CohivraStore, data: Snapshot, file: { name: string; uri: string; mimeType?: string; size?: number }, project_id: string | null, lastVersion = 0) {
  if (store.mode === 'cloud' && (file.size ?? 0) > 50 * 1024 * 1024) throw new Error('Online files must be 50 MB or smaller.');
  const mime = file.mimeType ?? 'application/octet-stream';
  const previous = Math.max(lastVersion, ...data.documents.filter((item) => item.name === file.name && item.project_id === project_id
    && !item.meeting_id && !item.task_id).map((item) => item.version));
  const { path, size } = await addFile(store, 'documents', file.name, file.uri, mime);
  return { name: file.name, path, mime, size_bytes: size, version: previous + 1, project_id, uploaded_by: data.userId };
}

/** Opens the share sheet, where the file can be saved to the phone, sent or opened in another app. */
export async function sendFile(store: CohivraStore, bucket: Bucket, path: string, name: string, mime: string): Promise<void> {
  const url = await store.fileUrl(bucket, path);
  if (!url) throw new Error('This file is missing on this phone.');
  if (!url.startsWith('file:')) return Linking.openURL(url);
  const copy = new File(Paths.cache, safeFileName(name));
  await new File(url).copy(copy, { overwrite: true });
  await Sharing.shareAsync(copy.uri, { mimeType: mime || undefined });
}
