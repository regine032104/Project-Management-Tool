"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import {
  actionItems, actionRows, agendaBody, attendanceRows, bodyText, formatDateTime, heading, LIVE_TRANSCRIPT_HEADING, loadBody, memberName, MOM_LABELS, momBody, momColors, momPrompt, momState,
  newBody, notesBody, para, projectKey, savePage, syncActions, toCsv, type Meeting, type Page, type PageKind,
} from "@cohivra/shared";
import { useWorkspace } from "@cohivra/shared/react";
import { downloadBlob } from "@/lib/download";
import { downloadSharePage } from "@/lib/share";
import { CellLabel } from "./Board";
import { Icon } from "./icons";
import { Recorder } from "./Recorder";
import { CopyButton, PageHeader } from "./ui";
import { Writing, type WritingHandle } from "./Writing";

const find = (pages: Page[], meetingId: string, kind: PageKind) => pages.find((p) => p.meeting_id === meetingId && p.kind === kind);

const filing = (meeting: Meeting, kind: PageKind, label: string, userId: string) => ({ title: `${label}: ${meeting.title}`, kind, project_id: meeting.project_id, meeting_id: meeting.id, created_by: userId });

export function Agenda({ meeting }: { meeting: Meeting }) {
  const { data } = useWorkspace();
  const page = find(data.pages, meeting.id, "agenda");
  return (
    <Writing page={page} draftKey={`agenda-${meeting.id}`} title={`Agenda: ${meeting.title}`}
      seed={() => agendaBody(data, meeting)} create={() => filing(meeting, "agenda", "Agenda", data.userId)}
      placeholder="List what will be discussed. Add screenshots or tables where they help." />
  );
}

export function Notes({ meeting }: { meeting: Meeting }) {
  const { data } = useWorkspace();
  const page = find(data.pages, meeting.id, "meeting_notes");
  return (
    <Writing page={page} draftKey={`notes-${meeting.id}`} title={`Notes: ${meeting.title}`}
      seed={() => notesBody(meeting)} create={() => filing(meeting, "meeting_notes", "Notes", data.userId)}
      placeholder="Write what is said and decided." />
  );
}

function Transcript({ meeting, locked }: { meeting: Meeting; locked: boolean }) {
  const { update, canEdit } = useWorkspace();
  const [text, setText] = useState(meeting.transcript ?? "");
  const dirty = text !== (meeting.transcript ?? "");
  return (
    <details className="rounded-xl border border-line p-3">
      <summary className="cursor-pointer font-semibold">Transcript notes</summary>
      <div className="card space-y-2 p-3">
        <textarea className="field min-h-40" aria-label="Transcript notes" readOnly={!canEdit || locked} placeholder="Paste or type a transcript here." value={text} onChange={(e) => setText(e.target.value)} />
        <div className="flex justify-end gap-2">
          {!!text.trim() && <CopyButton text={() => text} onError={() => {}} />}
          {canEdit && !locked && <button type="button" className="btn-primary" disabled={!dirty} onClick={() => void update("meetings", meeting.id, { transcript: text })}>{dirty ? "Save transcript" : "Saved"}</button>}
        </div>
      </div>
    </details>
  );
}

/** Minutes of meeting: a document that starts from what was recorded and stays fully editable. */
export function Minutes({ meeting, document }: { meeting: Meeting; document?: Page }) {
  const { data, store, insert, update, fail, canEdit } = useWorkspace();
  const writing = useRef<WritingHandle>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const page = document ?? find(data.pages, meeting.id, "mom");
  const state = momState(meeting);
  const approved = !!meeting.approved_at;
  const title = page?.title ?? `Minutes: ${meeting.title}`;
  const header = <PageHeader title={title} back={{ href: "/meetings?view=documents", label: "Documents" }} note="Meeting minutes">
    <Link className="btn-quiet" href={`/meetings/${meeting.id}`}><Icon name="meetings" className="size-4" />{meeting.title}</Link>
  </PageHeader>;

  /** The saved agenda and notes, so their pictures and wording carry into the minutes. */
  async function sources() {
    const read = async (kind: PageKind) => { const p = find(data.pages, meeting.id, kind); return p ? (await loadBody(store, p.id)).doc : undefined; };
    return { agenda: await read("agenda"), notes: await read("meeting_notes") };
  }
  async function create(blank: boolean) {
    setBusy(true);
    try {
      const body = blank ? newBody() : momBody(data, meeting, await sources());
      // Filed under the meeting only once its text is written, so it never opens blank.
      const row = await insert("pages", { ...filing(meeting, "mom", "Minutes", data.userId), meeting_id: null });
      if (row && (await update("pages", row.id, { ...(await savePage(store, row, body)), meeting_id: meeting.id }))) await update("meetings", meeting.id, { has_mom: true });
    } catch (e) { fail(e); }
    setBusy(false);
  }
  async function rebuild() {
    if (!window.confirm("Write the minutes again from the latest details, notes and action items? What is here now is kept in Versions.")) return;
    try {
      const previous = writing.current!.body().doc;
      await writing.current!.replace(momBody(data, meeting, { ...await sources(), previous }));
    } catch (e) { fail(e); }
  }
  async function makeTasks() {
    const saved = await writing.current!.save();
    const items = actionItems(writing.current!.body().doc, data.members);
    if (!items.length) return setNote("No action items found. List them under the “Action items” heading.");
    const { create: fresh, finish } = syncActions(items, data.tasks.filter((t) => t.meeting_id === meeting.id));
    if (!fresh.length && !finish.length) return setNote("Tasks already match the action items.");
    const projectId = fresh.length ? meeting.project_id ?? saved?.project_id ?? data.projects[0]?.id ?? (await insert("projects", { name: "General", key: projectKey("General", []) }))?.id : "";
    let added = 0;
    for (const item of fresh) {
      if (!projectId || !(await insert("tasks", { title: item.title, project_id: projectId, meeting_id: meeting.id, assignee_id: item.assignee, due_date: item.due, status: item.done ? "done" : "todo" }))) return;
      added += 1;
    }
    for (const task of finish) if (!(await update("tasks", task.id, { status: "done" }))) return;
    setNote(`${added} ${added === 1 ? "task" : "tasks"} added${finish.length ? `, ${finish.length} marked done` : ""}.`);
  }
  const approve = async () => {
    await writing.current?.save();
    await update("meetings", meeting.id, approved ? { approved_at: null, approved_by: null } : { has_mom: true, approved_at: new Date().toISOString(), approved_by: data.userId });
  };
  const csv = (name: string, rows: string[][]) => downloadBlob(`${name}.csv`, new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" }));
  async function share() {
    await writing.current?.save();
    await downloadSharePage(await store.load(), store, { projects: [], meetings: [meeting.id], references: false }, true, meeting.title);
  }
  const prompt = () => {
    const written = writing.current ? bodyText(writing.current.body()) : "";
    return momPrompt(data, meeting, written || [meeting.agenda, meeting.minutes, meeting.decisions].filter(Boolean).join("\n\n"));
  };

  if (!page) {
    return (
      <>{header}<div className="card rise mx-auto max-w-xl space-y-4 p-6 text-center">
        <h2 className="text-xl font-bold">Minutes of meeting</h2>
        <p className="text-[0.9375rem] text-muted">Start with the standard sections filled from this meeting’s details, agenda, notes and action items. Anything not recorded is left blank. You can edit, move or remove every part.</p>
        {canEdit ? (
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void create(false)}><Icon name="documents" className="size-4" />Create minutes</button>
            <button type="button" className="btn-quiet" disabled={busy} onClick={() => void create(true)}>Start blank</button>
          </div>
        ) : <p className="text-sm">No minutes have been written.</p>}
      </div></>
    );
  }

  return (
    <div className="space-y-4">
      {header}
      <div className="flex flex-wrap items-center gap-2">
        <span className="w-28 overflow-hidden rounded-md"><CellLabel colors={momColors[state]}>{MOM_LABELS[state]}</CellLabel></span>
        {approved && <span className="text-[0.8125rem] text-muted">Approved by {memberName(data, meeting.approved_by ?? null)}, {formatDateTime(meeting.approved_at!)}</span>}
        {canEdit && <button type="button" disabled={recording} className={`${approved ? "btn-quiet" : "btn-primary"} ml-auto`} onClick={() => void approve()}><Icon name="done" className="size-4" />{approved ? "Reopen to edit" : "Approve minutes"}</button>}
      </div>
      <div className="flex flex-wrap gap-2">
        {canEdit && <button type="button" className="btn-quiet" onClick={() => void makeTasks().catch(fail)}><Icon name="tasks" className="size-4" />Make tasks from action items</button>}
        <CopyButton label="Copy all" text={() => bodyText(writing.current!.body())} onError={fail} />
        <CopyButton label="Copy AI prompt" text={prompt} onError={fail} />
        <button type="button" className="btn-quiet" onClick={() => csv("action-items", actionRows(data, meeting.id))}><Icon name="download" className="size-4" />Action items (CSV)</button>
        <button type="button" className="btn-quiet" onClick={() => csv("attendance", attendanceRows(data, meeting))}><Icon name="download" className="size-4" />Attendance (CSV)</button>
        <button type="button" className="btn-quiet" title="One view-only page with the minutes and recordings" onClick={() => void share().catch(fail)}><Icon name="share" className="size-4" />Share with recordings</button>
        {canEdit && !approved && <button type="button" disabled={recording} className="btn-quiet" onClick={() => void rebuild()}><Icon name="history" className="size-4" />Rebuild from meeting</button>}
      </div>
      <p className="px-1 text-[0.8125rem] text-muted">“Copy AI prompt” puts your notes and transcript on the clipboard with instructions for an AI chat tool. Check its answer before using it. In action items, type @name to assign and “due 2026-12-31” to set a date.</p>
      {note && <p role="status" className="rise rounded-2xl bg-accent-soft px-4 py-3 text-sm">{note}</p>}
      <Writing key={page.id} handle={writing} page={page} locked={approved} draftKey={page.id} title={title} seed={() => newBody()} create={() => filing(meeting, "mom", "Minutes", data.userId)}
        beforeEditor={<Recorder meetingId={meeting.id} locked={approved} onActiveChange={setRecording} onSpeech={(text, first) => {
          const blocks = [para(text)];
          if (first) blocks.unshift(heading(2, LIVE_TRANSCRIPT_HEADING + formatDateTime(new Date().toISOString())));
          if (writing.current?.append(blocks)) void writing.current.save();
        }} />} />
      <Transcript meeting={meeting} locked={approved} />
    </div>
  );
}
