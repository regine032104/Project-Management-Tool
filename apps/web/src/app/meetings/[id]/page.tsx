"use client";
import Link from "next/link";
import { redirect, useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useDeferredValue, useState, type FormEvent } from "react";
import { meetingWhen, memberName, projectKey, statusLabel, type Meeting } from "@cohivra/shared";
import { useWorkspace } from "@cohivra/shared/react";
import { MeetingDetails } from "@/components/MeetingDetails";
import { Agenda, Notes } from "@/components/MeetingDocuments";
import { TaskPanel } from "@/components/TaskPanel";
import { Icon } from "@/components/icons";
import { Empty, Glide, PageHeader, PageTransition, Segmented, SectionTitle } from "@/components/ui";

export default function MeetingPage() {
  const { id } = useParams<{ id: string }>();
  const { data } = useWorkspace();
  const meeting = data.meetings.find((m) => m.id === id);
  return (
    <PageTransition>
      {meeting ? <Suspense><Detail key={meeting.id} meeting={meeting} /></Suspense>
        : <Empty icon="meetings">This meeting was not found. <Link className="font-semibold text-accent underline" href="/meetings" transitionTypes={["nav-back"]}>Back to meetings</Link></Empty>}
    </PageTransition>
  );
}

const TABS = ["details", "agenda", "notes"] as const;
type Tab = (typeof TABS)[number];

function Detail({ meeting }: { meeting: Meeting }) {
  const { data, remove } = useWorkspace();
  const router = useRouter();
  const asked = useSearchParams().get("tab");
  const [tab, setTab] = useState<Tab>(TABS.find((item) => item === asked) ?? "details");
  // Keep a section mounted after it opens so switching preserves typing.
  const [visited, setVisited] = useState<Tab[]>([tab]);
  function show(next: Tab) {
    setTab(next);
    setVisited((v) => (v.includes(next) ? v : [...v, next]));
    window.history.replaceState(null, "", next === "details" ? window.location.pathname : `?tab=${next}`);
  }
  if (asked === "mom" || asked === "recordings") redirect(`/documents/minutes/${meeting.id}`);
  async function destroy() {
    if (!window.confirm("Delete this meeting with its recordings, agenda, notes and minutes? Its tasks and attached files are kept.")) return;
    for (const r of data.recordings.filter((x) => x.meeting_id === meeting.id)) if (!(await remove("recordings", r.id))) return;
    if (await remove("meetings", meeting.id)) router.push("/meetings", { transitionTypes: ["nav-back"] });
  }
  const panel = (id: Tab, content: React.ReactNode) => visited.includes(id) && <div hidden={tab !== id} className="rise">{content}</div>;

  return (
    <>
      <PageHeader title={meeting.title} morph={`meeting-${meeting.id}`} back={{ href: "/meetings", label: "Meetings" }} note={`${meetingWhen(meeting)} · ${meeting.duration_minutes} min${meeting.location ? ` · ${meeting.location}` : ""}`}>
        <Link href={`/documents/minutes/${meeting.id}`} className="btn-quiet"><Icon name="documents" className="size-4" />Meeting minutes</Link>
      </PageHeader>
      <div className="mb-5 flex max-w-full overflow-x-auto pb-1">
        <Segmented label="Meeting section" value={tab} onChange={show} options={[{ id: "details", label: "Details" }, { id: "agenda", label: "Agenda" }, { id: "notes", label: "Notes" }]} />
      </div>
      {panel("details", <div className="mx-auto max-w-3xl"><MeetingDetails meeting={meeting} onDelete={() => void destroy()} /></div>)}
      {panel("agenda", <Agenda meeting={meeting} />)}
      {panel("notes", <div className="space-y-8"><Notes meeting={meeting} /><div className="mx-auto max-w-3xl"><ActionItems meeting={meeting} /></div></div>)}
    </>
  );
}

function ActionItems({ meeting }: { meeting: Meeting }) {
  const { data, insert, update, canEdit } = useWorkspace();
  const [title, setTitle] = useState("");
  const [assignee, setAssignee] = useState("");
  const [due, setDue] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [unresolved, setUnresolved] = useState(false);
  const tasks = useDeferredValue(data.tasks);
  const all = tasks.filter((t) => t.meeting_id === meeting.id);
  const items = unresolved ? all.filter((t) => t.status !== "done") : all;
  async function add(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    // A first action item should not require setting up a project beforehand.
    const projectId = meeting.project_id ?? data.projects[0]?.id ?? (await insert("projects", { name: "General", key: projectKey("General", []) }))?.id;
    if (projectId && (await insert("tasks", { title: title.trim(), project_id: projectId, meeting_id: meeting.id, assignee_id: assignee || null, due_date: due || null }))) { setTitle(""); setDue(""); }
  }
  return (
    <section>
      <div className="flex items-center justify-between gap-3">
        <SectionTitle>Action items</SectionTitle>
        {all.some((t) => t.status === "done") && <label className="mb-2.5 flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" className="check" checked={unresolved} onChange={(e) => setUnresolved(e.target.checked)} />Unfinished only</label>}
      </div>
      <ul className="group-list">
        {items.map((t) => (
          <Glide key={t.id} id={`action-${t.id}`} still={!!open}>
            <li className="flex items-center">
              {canEdit && <input type="checkbox" className="check ml-4" aria-label={`Done: ${t.title}`} checked={t.status === "done"} onChange={(e) => void update("tasks", t.id, { status: e.target.checked ? "done" : "todo" })} />}
              <button onClick={() => setOpen(t.id)} className="row min-w-0 flex-1">
                <span className="min-w-0 flex-1">
                  <span className="block text-[0.9375rem] font-medium">{t.title}</span>
                  <span className="text-[0.8125rem] text-muted">{[t.type === "bug" && "Ticket", t.assignee_id && memberName(data, t.assignee_id), statusLabel(t.status), t.due_date && `due ${t.due_date}`].filter(Boolean).join(" · ")}</span>
                </span>
                <Icon name="forward" className="size-4 text-muted" />
              </button>
              {canEdit && t.type !== "bug" && <button type="button" className="btn-quiet mr-2 px-3!" aria-label={`Turn ${t.title} into a ticket`} title="Turn into a ticket" onClick={() => void update("tasks", t.id, { type: "bug" })}><Icon name="tickets" className="size-4" /></button>}
            </li>
          </Glide>
        ))}
        {!items.length && <li className="px-4 py-4 text-[0.9375rem] text-muted">{all.length ? "Everything is done." : "No action items yet."}</li>}
      </ul>
      {canEdit && (
        <form onSubmit={add} className="card mt-3 space-y-2.5 p-3">
          <input className="field" aria-label="Action item" placeholder="New action item" value={title} onChange={(e) => setTitle(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            {data.members.length > 1 && <select aria-label="Person" className="field flex-1" value={assignee} onChange={(e) => setAssignee(e.target.value)}><option value="">Nobody yet</option>{data.members.map((m) => <option key={m.user_id} value={m.user_id}>{m.full_name}</option>)}</select>}
            <input aria-label="Due date" type="date" className="field flex-1" value={due} onChange={(e) => setDue(e.target.value)} />
            <button className="btn-quiet">Add</button>
          </div>
        </form>
      )}
      {open && <TaskPanel key={open} taskId={open} onClose={() => setOpen(null)} />}
    </section>
  );
}
