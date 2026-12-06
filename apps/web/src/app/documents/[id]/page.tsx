"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useRef, useState, type ChangeEvent } from "react";
import { doesTask, isTicket, kindLabel, memberName, newBody, PAGE_KINDS, type Page, type PageKind } from "@cohivra/shared";
import { useWorkspace } from "@cohivra/shared/react";
import { Comments } from "@/components/Comments";
import { useFileUpload } from "@/components/Files";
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
  const [importing, setImporting] = useState(false);
  const task = data.tasks.find((t) => t.id === page.task_id);
  const meeting = data.meetings.find((m) => m.id === page.meeting_id);
  // The work of a task belongs to the person doing it. Everyone else reads it and comments, and can print or download it once the task is done.
  const watching = !!task && !isTicket(task) && !doesTask(task, data.userId);
  // A task's document keeps to the writing: no Share, Delete, Versions or link back to the task (the Tasks link above goes back).
  const taskDoc = !!task && !isTicket(task);
  const finished = task?.status === "done";
  const waiting = watching && !finished ? "Print and download open once the task is done" : undefined;
  const editing = canEdit && !watching;
  const me = data.members.find((m) => m.user_id === data.userId)?.full_name;
  // Anyone looking at a task's document can comment on it; the person doing the task can answer and resolve.
  const commenter = { id: data.userId, name: me || "You" };
  const keepSource = useFileUpload({ project_id: page.project_id });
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
  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setImporting(true);
    try {
      const { importDocument } = await import("@cohivra/editor");
      const { body, notes } = await importDocument(file).catch(() => {
        throw new Error(`${file.name} could not be opened. It may be damaged or password protected.`);
      });
      const editor = writing.current;
      if (!editor) return;
      if (!editor.append(body.doc.content ?? [])) throw new Error("The file could not be added to this document.");
      await editor.save();
      await keepSource(file);
      if (notes.length && writing.current) window.alert(notes.join("\n"));
    } catch (e) { fail(e); }
    finally { setImporting(false); }
  }
  return (
    <>
      <PageHeader title={page.title} back={task && !isTicket(task) ? { href: `/projects?project=${task.project_id}`, label: "Tasks" } : { href: "/meetings?view=documents", label: "Documents" }} note={kindLabel(page.kind)} />
      {watching && task && (
        <p role="status" className="mb-3 border-l-2 border-accent pl-3 text-[0.9375rem]">
          This is {memberName(data, task.assignee_id)}’s work. You can read it as it is updated. To ask for a change, select the words and press the comment button that appears beside them.{" "}
          {finished ? "The task is done, so you can print and download it." : "Print and download open once the task is done."}
        </p>
      )}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input aria-label="Title" className="field min-w-0 flex-1 basis-56" readOnly={!editing} value={title} onChange={(e) => setTitle(e.target.value)} onBlur={rename} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
        {editing && !page.meeting_id && (
          <>
            <Filter label="Type" value={page.kind} onChange={(v) => void update("pages", page.id, { kind: v as PageKind })} options={PAGE_KINDS.filter((k) => !["ticket", "agenda", "meeting_notes", "mom", "task"].includes(k.id) || k.id === page.kind)} />
            {!page.task_id && <Filter label="Project folder" value={page.project_id ?? ""} onChange={(v) => void update("pages", page.id, { project_id: v || null })} options={[{ id: "", label: "No project" }, ...data.projects.map((p) => ({ id: p.id, label: p.name }))]} />}
          </>
        )}
        {task && isTicket(task) && <Link className="btn-quiet" href={`/tickets/${task.id}`} transitionTypes={["nav-forward"]}><Icon name={isTicket(task) ? "tickets" : "tasks"} className="size-4" />{task.title}</Link>}
        {meeting && <Link className="btn-quiet" href={`/meetings/${meeting.id}`} transitionTypes={["nav-forward"]}><Icon name="meetings" className="size-4" />{meeting.title}</Link>}
      </div>
      <Writing handle={writing} page={page} seed={() => newBody()} create={() => ({ ...page })} draftKey={page.id} title={page.title}
        locked={watching} lockedLabel="Comment only" exportBlocked={waiting} commenter={taskDoc ? commenter : undefined} noVersions={taskDoc}
        actions={(
          <>
            {editing && !task && !meeting && <label className="btn-quiet cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent has-disabled:opacity-50" title="Add the file contents to this document">
              <Icon name="upload" className="size-4" />{importing ? "Importing…" : "Import file"}
              <input type="file" accept=".docx,.html,.htm,.md,.txt,.json" className="sr-only" disabled={importing} onChange={(e) => void importFile(e)} />
            </label>}
            {!taskDoc && <button type="button" className="btn-quiet" title="A view-only web page you can send to anyone" onClick={() => void share().catch(fail)}><Icon name="share" className="size-4" />Share</button>}
            {editing && !taskDoc && <button type="button" aria-label="Delete document" title="Delete document" className="btn-danger px-3!" onClick={() => void destroy()}><Icon name="trash" className="size-4" /></button>}
          </>
        )} />
      {task && !isTicket(task) && <div className="mt-8 max-w-3xl"><Comments taskId={task.id} /></div>}
    </>
  );
}
