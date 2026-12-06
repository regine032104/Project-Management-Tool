"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useRef, useState } from "react";
import { formatDate, newBody, paragraphs, PRIORITIES, priorityLabel, STATUSES, ticketBody, ticketDocument, type Task } from "@cohivra/shared";
import { useWorkspace } from "@cohivra/shared/react";
import { Empty, Field, PageTransition } from "@/components/ui";
import { Icon } from "@/components/icons";
import { Writing, type WritingHandle } from "@/components/Writing";

export default function TicketPage() {
  const { id } = useParams<{ id: string }>();
  const { data } = useWorkspace();
  const ticket = data.tasks.find((t) => t.id === id);
  return (
    <PageTransition>
      {ticket ? <Detail key={ticket.id} ticket={ticket} />
        : <Empty icon="tickets">This ticket was not found. <Link className="font-semibold text-accent underline" href="/tickets" transitionTypes={["nav-back"]}>Back to tickets</Link></Empty>}
    </PageTransition>
  );
}

function Detail({ ticket }: { ticket: Task }) {
  const { data, update, canEdit } = useWorkspace();
  const [title, setTitle] = useState(ticket.title);
  const [moving, setMoving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const writing = useRef<WritingHandle>(null);
  const project = data.projects.find((p) => p.id === ticket.project_id);
  const page = data.pages.find((p) => p.task_id === ticket.id && p.kind === "ticket");
  const set = (patch: Partial<Task>) => void update("tasks", ticket.id, patch);
  const rename = () => {
    const next = title.trim();
    if (!next) setTitle(ticket.title);
    else if (next !== ticket.title) set({ title: next });
  };

  async function download() {
    setDownloading(true);
    await writing.current?.download();
    setDownloading(false);
  }

  async function move(projectId: string) {
    if (projectId === ticket.project_id) return;
    setMoving(true);
    await update("tasks", ticket.id, { project_id: projectId });
    setMoving(false);
  }

  return (
    <>
      {/* The title and project are in the fields on the side, so only the way back is shown here. */}
      <header className="mb-2">
        <Link href="/tickets" transitionTypes={["nav-back"]} className="pressable -ml-1.5 inline-flex min-h-11 items-center gap-0.5 pr-2 text-[0.9375rem] font-medium text-accent md:min-h-8"><Icon name="back" />Tickets</Link>
        <h1 className="sr-only">{ticket.title}</h1>
      </header>
      <div className="grid items-start gap-5 lg:-mb-7 lg:grid-cols-[minmax(0,1fr)_14rem]">
        <section className="min-w-0 lg:[--ce-height:max(32rem,calc(100dvh-5rem))] lg:[&_.ce-scroll]:overscroll-y-contain" aria-label="Issue details and requested changes">
          <Writing handle={writing} page={page} draftKey={`ticket-${ticket.id}`} title={ticket.title} isTicket noDownloadButton
            placeholder="Paste a screenshot (Ctrl+V), then write what should change under it."
            seed={() => (ticket.description.trim() ? newBody(paragraphs(ticket.description)) : ticketBody())}
            create={() => ({ title: ticket.title, kind: "ticket", project_id: ticket.project_id, task_id: ticket.id, created_by: data.userId })}
            whole={(body) => ticketDocument(data, ticket, body)} />
        </section>
        <aside aria-label="Ticket fields" className="grid grid-cols-2 gap-x-3 gap-y-2.5 sm:grid-cols-3 lg:sticky lg:top-16 lg:grid-cols-1 lg:[&_.field]:min-h-8 lg:[&_.field]:px-2.5 lg:[&_.field]:py-1 lg:[&_.field]:text-sm">
          <div className="col-span-full"><Field label="Title"><input className="field" readOnly={!canEdit} spellCheck={canEdit} value={title} onChange={(e) => setTitle(e.target.value)} onBlur={rename} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} /></Field></div>
          <Field label="Project">
            <select className="field" disabled={!canEdit || moving || !data.projects.length} value={ticket.project_id} onChange={(e) => void move(e.target.value)}>
              {!project && <option value={ticket.project_id} disabled>Project unavailable</option>}
              {data.projects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </Field>
          <Field label="Priority"><select className="field" disabled={!canEdit} value={ticket.priority} onChange={(e) => set({ priority: e.target.value as Task["priority"] })}>{PRIORITIES.map((p) => <option key={p} value={p}>{priorityLabel(p)}</option>)}</select></Field>
          <Field label="Status"><select className="field" disabled={!canEdit} value={ticket.status} onChange={(e) => set({ status: e.target.value as Task["status"] })}>{STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></Field>
          <Field label="Assigned to"><select className="field" disabled={!canEdit} value={ticket.assignee_id ?? ""} onChange={(e) => set({ assignee_id: e.target.value || null })}><option value="">Nobody yet</option>{data.members.map((m) => <option key={m.user_id} value={m.user_id}>{m.full_name}</option>)}</select></Field>
          <dl>
            <dt className="eyebrow mb-1.5 px-1">Created on</dt>
            <dd className="field"><time dateTime={ticket.created_at}>{formatDate(ticket.created_at)}</time></dd>
          </dl>
          <Field label="Due date"><input className="field" type="date" disabled={!canEdit} value={ticket.due_date ?? ""} onChange={(e) => set({ due_date: e.target.value || null })} /></Field>
          <div className="col-span-full">
            <button type="button" className="btn-quiet w-full" disabled={downloading} onClick={() => void download()}><Icon name="download" className="size-4" />{downloading ? "Preparing…" : "Download"}</button>
          </div>
        </aside>
      </div>
    </>
  );
}
