import { loadBody } from './pages';
import { imageInfo, safeLink, type RichNode } from './richtext';
import type { CohivraStore } from './store';
import type { Meeting, Page } from './types';

export interface ContentResource {
  kind: 'image' | 'link';
  name: string;
  url: string;
}

export interface DocumentResource extends ContentResource {
  id: string;
  page: Page;
}

export function documentResources(doc: RichNode): ContentResource[] {
  const pictures = new Map<string, ContentResource>();
  const links = new Map<string, ContentResource>();
  function visit(node: RichNode) {
    if (node.type === 'image') {
      const { src, alt } = imageInfo(node);
      if (src) pictures.set(src, { kind: 'image', name: alt, url: src });
    }
    for (const mark of node.marks ?? []) {
      if (mark.type !== 'link' || typeof mark.attrs?.href !== 'string') continue;
      const url = safeLink(mark.attrs.href);
      if (url && !links.has(url)) links.set(url, { kind: 'link', name: node.text?.trim() || url, url });
    }
    for (const child of node.content ?? []) visit(child);
  }
  visit(doc);
  return [...pictures.values(), ...links.values()];
}

export function linksOfMeeting(meeting: Meeting): ContentResource[] {
  const urls = new Set([meeting.video_link ?? '', meeting.location].map(safeLink).filter(Boolean));
  return [...urls].map((url) => ({ kind: 'link', name: meeting.title, url }));
}

export function documentProject(page: Page, meetings: Meeting[]) {
  const meeting = page.meeting_id ? meetings.find((item) => item.id === page.meeting_id) : undefined;
  return meeting ? meeting.project_id : page.project_id;
}

export async function loadDocumentResources(store: CohivraStore, pages: Page[]) {
  const resources: DocumentResource[] = [];
  const failures: string[] = [];
  // Limit concurrent reads because a rich document can contain large images.
  for (let from = 0; from < pages.length; from += 8) {
    const batch = pages.slice(from, from + 8);
    const results = await Promise.allSettled(batch.map((page) => loadBody(store, page.id)));
    results.forEach((result, index) => {
      const page = batch[index];
      if (result.status === 'rejected') failures.push(page.title);
      else documentResources(result.value.doc).forEach((item, order) => resources.push({ ...item, id: `${page.id}-${order}`, page }));
    });
  }
  return { resources, failures };
}
