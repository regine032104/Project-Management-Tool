"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { documentProject, fileKind, formatDuration, linksOfMeeting, loadDocumentResources, recordingFileName, type ContentResource } from "@cohivra/shared";
import { useWorkspace } from "@cohivra/shared/react";
import { downloadStored } from "@/lib/download";
import { FileList } from "./Files";
import { Icon } from "./icons";
import { Empty, SectionTitle } from "./ui";

export function WorkspaceFiles({ project, kind, query }: { project: string; kind: string; query: string }) {
  const { data, store, fail } = useWorkspace();
  const [index, setIndex] = useState<(Awaited<ReturnType<typeof loadDocumentResources>> & { project: string }) | null>(null);
  const inspectDocuments = !kind || kind === "image" || kind === "link";
  const { pages, meetings } = data;

  useEffect(() => {
    if (!inspectDocuments) return;
    let current = true;
    const visible = project ? pages.filter((page) => documentProject(page, meetings) === project) : pages;
    void loadDocumentResources(store, visible).then((result) => { if (current) setIndex({ ...result, project }); }, fail);
    return () => { current = false; };
  }, [fail, inspectDocuments, meetings, pages, project, store]);

  const needle = query.trim().toLowerCase();
  const matches = (name: string) => name.toLowerCase().includes(needle);
  const meetingById = new Map(meetings.map((meeting) => [meeting.id, meeting]));
  const files = data.documents.filter((file) => {
    const meeting = file.meeting_id ? meetingById.get(file.meeting_id) : undefined;
    const projectId = meeting ? meeting.project_id : file.project_id;
    return (!project || projectId === project) && (!kind || fileKind(file.name, file.mime) === kind) && matches(file.name);
  }).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const recordings = !kind || kind === "media" ? data.recordings.flatMap((recording) => {
    const meeting = meetingById.get(recording.meeting_id);
    const name = recordingFileName(meeting?.title ?? "Meeting", recording.created_at, recording.mime);
    return (!project || meeting?.project_id === project) && (matches(name) || matches(meeting?.title ?? "")) ? [{ recording, meeting, name }] : [];
  }).sort((a, b) => b.recording.created_at.localeCompare(a.recording.created_at)) : [];
  const embedded = inspectDocuments ? (index?.resources ?? []).filter((item) => !project || documentProject(item.page, meetings) === project)
    .map((item) => ({ ...item, source: item.page.title, sourceHref: `/documents/${item.page.id}` })) : [];
  const meetingLinks = !kind || kind === "link" ? meetings.filter((meeting) => !project || meeting.project_id === project)
    .flatMap((meeting) => linksOfMeeting(meeting).map((item, i) => ({ ...item, id: `meeting-${meeting.id}-${i}`, source: "Meeting", sourceHref: `/meetings/${meeting.id}` }))) : [];
  const resources = [...embedded, ...meetingLinks].filter((item) => (!kind || item.kind === kind)
    && (matches(item.name) || matches(item.source) || (item.kind === "link" && matches(item.url))));
  const loading = inspectDocuments && index?.project !== project;

  return (
    <div className="space-y-5">
      {!!files.length && <section><SectionTitle>Uploads</SectionTitle><FileList files={files} /></section>}
      {!!recordings.length && <section>
        <SectionTitle>Meeting audio</SectionTitle>
        <ul className="group-list">
          {recordings.map(({ recording, meeting, name }) => <li key={recording.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
            <span className="min-w-0"><span className="block break-all font-semibold">{name}</span><span className="text-muted">{formatDuration(recording.duration_seconds)}</span></span>
            <div className="flex flex-wrap gap-2">
              {meeting && <Link href={`/documents/minutes/${meeting.id}`} className="btn-quiet">Open minutes</Link>}
              <button type="button" className="btn-quiet" onClick={() => void downloadStored(store, "recordings", recording.path, name).catch(fail)}>
                <Icon name="download" className="size-4" />Download
              </button>
            </div>
          </li>)}
        </ul>
      </section>}
      {!!resources.length && <section>
        <SectionTitle>{kind === "image" ? "Embedded images" : kind === "link" ? "Links" : "Images and links"}</SectionTitle>
        <ul className="group-list">{resources.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
          <ResourceLink item={item} />
          <Link href={item.sourceHref} className="btn-quiet">{item.source}</Link>
        </li>)}</ul>
      </section>}
      {loading && <p role="status" className="text-sm text-muted">Checking documents for images and links…</p>}
      {inspectDocuments && !!index?.failures.length && <p role="status" className="text-sm text-signal">Some documents could not be checked for images and links.</p>}
      {!loading && !files.length && !recordings.length && !resources.length && <Empty icon="documents">
        {project || kind || needle ? "No files match these filters." : "No files yet."}
      </Empty>}
    </div>
  );
}

function ResourceLink({ item }: { item: ContentResource }) {
  const dataImage = /^data:image\/([a-z]+);base64,/i.exec(item.url);
  const extension = dataImage?.[1]?.toLowerCase().replace("jpeg", "jpg");
  const filename = extension && !item.name.toLowerCase().endsWith(`.${extension}`) ? `${item.name}.${extension}` : item.name;
  return (
    <a className="flex min-w-0 flex-1 items-center gap-2 font-semibold text-accent hover:underline" href={item.url}
      {...(dataImage ? { download: filename } : { target: "_blank", rel: "noopener noreferrer" })}>
      <Icon name={item.kind === "image" ? "paperclip" : "link"} className="size-4" />
      <span className="break-all" title={item.kind === "link" ? item.url : "Download image"}>{item.name}</span>
    </a>
  );
}
