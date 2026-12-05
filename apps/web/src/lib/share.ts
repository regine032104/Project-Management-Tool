import { loadBody, sharePage, type CohivraStore, type PageBody, type ShareChoice, type Snapshot } from "@cohivra/shared";
import { downloadBlob } from "./download";
import { toDataUrl } from "./local";

/** Builds the view-only page and saves it, ready to send to someone. */
export async function downloadSharePage(data: Snapshot, store: CohivraStore, choice: ShareChoice, withRecordings: boolean, name = data.workspace.name) {
  const audio: Record<string, string> = {};
  if (withRecordings) {
    for (const r of data.recordings.filter((x) => choice.meetings.includes(x.meeting_id))) {
      const url = await store.fileUrl("recordings", r.path);
      if (!url) continue;
      const response = await fetch(url);
      if (response.ok) audio[r.id] = await toDataUrl(new Blob([await response.arrayBuffer()], { type: r.mime }));
    }
  }
  const bodies: Record<string, PageBody> = {};
  for (const page of data.pages) bodies[page.id] = await loadBody(store, page.id);
  const slug = name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || "cohivra";
  downloadBlob(`${slug}-view-only.html`, new Blob(sharePage(data, choice, audio, new Date(), bodies), { type: "text/html;charset=utf-8" }));
}
