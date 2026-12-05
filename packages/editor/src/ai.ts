import { DOCUMENT_CSS, imageSize, type AiPacket } from '@cohivra/shared';
import JSZip from 'jszip';

/**
 * Puts the report on the clipboard with its pictures where the browser and the destination allow it.
 * Plain text, which names each screenshot, is always offered alongside.
 */
export async function copyForAi(packet: AiPacket): Promise<'rich' | 'text'> {
  try {
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([packet.html], { type: 'text/html' }), 'text/plain': new Blob([packet.text], { type: 'text/plain' }) })]);
      return 'rich';
    }
  } catch { /* fall back to plain text below */ }
  await navigator.clipboard.writeText(packet.text);
  return 'text';
}

const data = (url: string) => url.slice(url.indexOf(',') + 1);

/** For tools that cannot take pictures and formatting in one paste: the report plus numbered image files. */
export async function aiPackage(packet: AiPacket): Promise<Blob> {
  const zip = new JSZip();
  zip.file('ticket.md', packet.markdown);
  zip.file('ticket.html', `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Ticket</title><style>${DOCUMENT_CSS}</style></head><body><main>${packet.html}</main></body></html>`);
  for (const picture of packet.pictures) {
    if (!picture.data.startsWith('data:')) continue;
    zip.file(`screenshots/${picture.name}`, data(picture.data), { base64: true });
    if (picture.original.startsWith('data:')) zip.file(`originals/${picture.name.replace(/\.\w+$/, '')}.${imageSize(picture.original)?.type ?? 'png'}`, data(picture.original), { base64: true });
  }
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}
