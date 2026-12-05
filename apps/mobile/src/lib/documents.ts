import { isTicket, savePage, type Draft, type Page, type PageBody, type Task } from '@cohivra/shared';
import { useWorkspace } from '@cohivra/shared/react';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useRef } from 'react';

export const openDocument = (id: string) => router.push({ pathname: '/document/[id]', params: { id } });

export const openTask = (task: Task) => router.push({ pathname: isTicket(task) ? '/ticket/[id]' : '/task/[id]', params: { id: task.id } });

/** Opens a document, writing it first if it does not exist yet. */
export function useDocument() {
  const { data, store, insert, update, fail } = useWorkspace();
  const busy = useRef(false);
  async function create(row: Draft<'pages'>, body: PageBody): Promise<Page | null> {
    try {
      // Filed under its task or meeting only once its text is written, so it never opens blank.
      const page = await insert('pages', { ...row, task_id: null, meeting_id: null, created_by: data.userId });
      if (!page) return null;
      const patch = { ...(await savePage(store, page, body)), task_id: row.task_id ?? null, meeting_id: row.meeting_id ?? null };
      return (await update('pages', page.id, patch)) ? ({ ...page, ...patch } as Page) : null;
    } catch (e) { fail(e); return null; }
  }
  async function open(existing: Page | undefined, row: Draft<'pages'>, seed: () => PageBody) {
    if (busy.current) return;
    busy.current = true;
    const page = existing ?? (await create(row, seed()));
    busy.current = false;
    if (page) openDocument(page.id);
  }
  return { create, open };
}

/** Writes a file the app made and offers it to other apps, or to keep in Files or Drive. */
export async function shareFile(name: string, mime: string, content: string, encoding: 'utf8' | 'base64' = 'utf8') {
  const file = new File(Paths.cache, name.replace(/[/\\:*?"<>|]+/g, '-'));
  file.create({ overwrite: true });
  await file.write(content, { encoding });
  await Sharing.shareAsync(file.uri, { mimeType: mime });
}

/** Screenshots from the photo library, as data the editor can hold. */
export async function pickPictures(): Promise<string[]> {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, base64: true, quality: 0.85 });
  if (result.canceled) return [];
  return result.assets.flatMap((a) => (a.base64 ? [`data:${a.mimeType && /png|jpe?g|gif|webp/.test(a.mimeType) ? a.mimeType : 'image/jpeg'};base64,${a.base64}`] : []));
}

export async function pickDocument() {
  const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
  const file = result.canceled ? null : result.assets[0];
  return file ? { ...file, base64: await new File(file.uri).base64() } : null;
}
