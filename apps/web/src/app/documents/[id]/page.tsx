"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { isTicket, kindLabel, newBody, PAGE_KINDS, type Page, type PageKind } from "@cohivra/shared";
import { useWorkspace } from "@cohivra/shared/react";
import { Icon } from "@/components/icons";
import { Minutes } from "@/components/MeetingDocuments";
import { Empty, Filter, PageHeader, PageTransition } from "@/components/ui";
import { Writing, type WritingHandle } from "@/components/Writing";
import { downloadSharePage } from "@/lib/share";

export default function DocumentPage() {
  const { id } = useParams<{ id: string }>();
  const { data } = useWorkspace();
  const page = data.pages.find((p) => p.id === id);
  const meeting = page?.kind === "mom" ? data.meetings.find((item) => item.id === page.meeting_id) : undefined;
  return (
    <PageTransition>
      {page ? (meeting ? <Minutes key={page.id} meeting={meeting} document={page} /> : <Detail key={page.id} page={page} />)
        : <Empty icon="documents">This document was not found. <Link className="font-semibold text-accent underline" href="/meetings?view=documents" transitionTypes={["nav-back"]}>Back to documents</Link></Empty>}
    </PageTransition>
  );
}

function Detail({ page }: { page: Page }) {
  const { data, store, update, remove, fail, canEdit } = useWorkspace();
  const router = useRouter();
  const writing = useRef<WritingHandle>(null);
  const [title, setTitle] = useState(page.title);
  const task = data.tasks.find((t) => t.id === page.task_id);
  const meeting = data.meetings.find((m) => m.id === page.meeting_id);
  const rename = () => {
    const next = title.trim();
    if (!next) setTitle(page.title);
    else if (next !== page.title) void update("pages", page.id, { title: next });
  };
  async function share() {
    await writing.current?.save();
    await downloadSharePage(data, store, { projects: [], meetings: [], references: false, pages: [page.id] }, false, page.title);
  }
  async function destroy() {
    if (!window.confirm(`Delete "${page.title}" and its earlier versions?`)) return;
    writing.current?.discard();
    if (await remove("pages", page.id)) router.push("/meetings?view=documents", { transitionTypes: ["nav-back"] });
  }
  return (
    <>
      <PageHeader title={page.title} back={{ href: "/meetings?view=documents", label: "Documents" }} note={kindLabel(page.kind)} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input aria-label="Title" className="field min-w-0 flex-1 basis-56" readOnly={!canEdit} value={title} onChange={(e) => setTitle(e.target.value)} onBlur={rename} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
        {canEdit && !page.meeting_id && (
          <>
            <Filter label="Type" value={page.kind} onChange={(v) => void update("pages", page.id, { kind: v as PageKind })} options={PAGE_KINDS.filter((k) => !["ticket", "agenda", "meeting_notes", "mom", "task"].includes(k.id) || k.id === page.kind)} />
            {!page.task_id && <Filter label="Project folder" value={page.project_id ?? ""} onChange={(v) => void update("pages", page.id, { project_id: v || null })} options={[{ id: "", label: "No project" }, ...data.projects.map((p) => ({ id: p.id, label: p.name }))]} />}
          </>
        )}
        {task && <Link className="btn-quiet" href={isTicket(task) ? `/tickets/${task.id}` : `/projects`} transitionTypes={["nav-forward"]}><Icon name={isTicket(task) ? "tickets" : "tasks"} className="size-4" />{task.title}</Link>}
        {meeting && <Link className="btn-quiet" href={`/meetings/${meeting.id}`} transitionTypes={["nav-forward"]}><Icon name="meetings" className="size-4" />{meeting.title}</Link>}
      </div>
      <Writing handle={writing} page={page} seed={() => newBody()} create={() => ({ ...page })} draftKey={page.id} title={page.title}
        actions={(
          <>
            <button type="button" className="btn-quiet" title="A view-only web page you can send to anyone" onClick={() => void share().catch(fail)}><Icon name="share" className="size-4" />Share</button>
            {canEdit && <button type="button" aria-label="Delete document" title="Delete document" className="btn-danger px-3!" onClick={() => void destroy()}><Icon name="trash" className="size-4" /></button>}
          </>
        )} />
    </>
  );
}
