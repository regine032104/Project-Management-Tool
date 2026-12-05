import { loadBody, safeFileName, sharePage, type CohivraStore, type PageBody, type ShareChoice, type Snapshot } from '@cohivra/shared';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

async function audioData(url: string, mime: string): Promise<string> {
  if (url.startsWith('file:')) return `data:${mime};base64,${await new File(url).base64()}`;
  const blob = await (await fetch(url)).blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('A recording could not be added.'));
    reader.readAsDataURL(blob);
  });
}

/** Builds the view-only page and opens the share sheet, ready to send to someone. */
export async function shareWork(data: Snapshot, store: CohivraStore, choice: ShareChoice, withRecordings: boolean, name = data.workspace.name) {
  const audio: Record<string, string> = {};
  if (withRecordings) {
    for (const r of data.recordings.filter((x) => choice.meetings.includes(x.meeting_id))) {
      const url = await store.fileUrl('recordings', r.path);
      if (url) audio[r.id] = await audioData(url, r.mime);
    }
  }
  const bodies: Record<string, PageBody> = {};
  for (const p of data.pages) bodies[p.id] = await loadBody(store, p.id);
  const page = new File(Paths.cache, `${safeFileName(name)}-view-only.html`);
  page.create({ overwrite: true });
  for (const part of sharePage(data, choice, audio, new Date(), bodies)) await page.write(part, { append: true });
  await Sharing.shareAsync(page.uri, { mimeType: 'text/html' });
}
