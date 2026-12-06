"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDeferredValue, useState, ViewTransition, type CSSProperties, type FormEvent } from "react";
import { archivedProjects, formatDateTime, localDate, localZone, meetingGroups, memberName, type Meeting } from "@cohivra/shared";
import { useWorkspace } from "@cohivra/shared/react";
import { Attendees } from "@/components/Attendees";
import { TableGroup } from "@/components/Board";
import { Icon } from "@/components/icons";
import { Avatar, Empty, Field, FilterBar, Glide, Modal, SearchField, Segmented } from "@/components/ui";

const COLUMNS = ["Meeting", "Date", "Attendees", "Tasks"];
const WIDTHS = { "--board-min": "37rem", "--col-2": "12.5rem", "--col-3": "7rem", "--col-4": "5.5rem" } as CSSProperties;
type View = "all" | "attended";

export function MeetingsPanel({ project }: { project: string }) {
  const { data, canEdit } = useWorkspace();
  const [view, setView] = useState<View>("all");
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState("");
  const meetings = useDeferredValue(data.meetings);
  // Meetings of a finished project are in the archive.
  const archived = archivedProjects(data);
  const matches = (m: Meeting) => (project ? m.project_id === project : !(m.project_id && archived.has(m.project_id)))
    && `${m.title} ${m.description ?? ""} ${m.location} ${m.agenda} ${m.minutes} ${m.decisions} ${m.transcript ?? ""} ${data.pages.filter((p) => p.meeting_id === m.id).map((p) => p.excerpt).join(" ")}`.toLowerCase().includes(query.trim().toLowerCase());
  const filtering = !!(query || project);
  const listed = (view === "attended" ? meetings.filter((m) => m.attendee_ids.includes(data.userId)) : meetings).filter(matches);
  const groups = meetingGroups(listed).filter((g) => (view === "attended" ? g.id === "past" : (g.id !== "cancelled" || g.meetings.length) && (!filtering || g.meetings.length)));
  const lastOpenGroup = groups.findLast((group) => group.id !== "cancelled")?.id;

  const row = (m: Meeting) => {
    const actions = data.tasks.filter((t) => t.meeting_id === m.id);
    const href = `/meetings/${m.id}`;
    return (
      <Glide key={m.id} id={`meeting-row-${m.id}`} still={creating}>
        <tr>
          <td>
            <Link href={href} transitionTypes={["nav-forward"]} className="flex min-h-11 items-center px-3 hover:text-accent">
              <ViewTransition name={`meeting-${m.id}`} share="auto" default="none"><span className="block min-w-0 truncate font-semibold">{m.title}</span></ViewTransition>
            </Link>
          </td>
          <td className="tabular text-center text-[0.8125rem]">{formatDateTime(m.starts_at)}</td>
          <td>
            <span className="flex justify-center -space-x-1.5">
              {m.attendee_ids.slice(0, 3).map((id) => <Avatar key={id} name={memberName(data, id)} />)}
              {m.attendee_ids.length > 3 && <span className="tabular flex size-7 items-center justify-center rounded-full bg-sunken text-[11px] font-semibold">+{m.attendee_ids.length - 3}</span>}
            </span>
          </td>
          <td className="tabular text-center">{actions.length ? `${actions.filter((t) => t.status === "done").length}/${actions.length}` : "0"}</td>
        </tr>
      </Glide>
    );
  };

  return (
    <section aria-label="Meetings">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Segmented label="Show meetings" value={view} onChange={setView} options={[{ id: "all", label: "All" }, { id: "attended", label: "I attended" }]} />
        {canEdit && <button className="btn-primary" onClick={() => setCreating(true)}><Icon name="plus" className="size-4" />New meeting</button>}
      </div>
      <FilterBar active={!!query} onClear={() => setQuery("")}>
        <SearchField label="Search meetings" placeholder="Search meetings and notes" className="max-w-64" value={query} onChange={(e) => setQuery(e.target.value)} />
      </FilterBar>
      <div key={view} className="rise">
        {!listed.length ? (
          <Empty icon="meetings">{filtering ? "No meetings match these filters." : view === "all" ? "No meetings yet. Create one to record it and write its minutes." : "No past meetings list you as an attendee."}</Empty>
        ) : (
          <div className="space-y-6" style={WIDTHS}>
            {groups.map((g) => (
              <TableGroup key={g.id} title={g.title} color={g.color} count={`${g.meetings.length} ${g.meetings.length === 1 ? "meeting" : "meetings"}`} columns={COLUMNS} closed={g.id === "cancelled"}
                footer={canEdit && view === "all" && g.id === lastOpenGroup ? <tr><td colSpan={COLUMNS.length}><button type="button" className="btn-quiet ml-2" onClick={() => setCreating(true)}><Icon name="plus" className="size-4" />Add meeting</button></td></tr> : undefined}>
                {g.meetings.map(row)}
                {!g.meetings.length && <tr><td colSpan={COLUMNS.length} className="board-note">No meetings.</td></tr>}
              </TableGroup>
            ))}
          </div>
        )}
      </div>
      {creating && <NewMeeting projectId={project} onClose={() => setCreating(false)} />}
    </section>
  );
}

/** The next quarter hour, in the format a datetime-local input expects. */
function soon() {
  const d = new Date(Math.ceil(Date.now() / 900000) * 900000);
  return `${localDate(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function NewMeeting({ onClose, projectId }: { onClose: () => void; projectId: string }) {
  const { data, insert, error } = useWorkspace();
  const router = useRouter();
  const [form, setForm] = useState(() => ({ title: "", when: soon(), duration: 30, location: "", agenda: "", project: projectId, attendees: [data.userId] }));
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !form.title.trim()) return;
    setBusy(true);
    const created = await insert("meetings", {
      title: form.title.trim(), starts_at: new Date(form.when).toISOString(), duration_minutes: form.duration,
      location: form.location, agenda: form.agenda, project_id: form.project || null, attendee_ids: form.attendees,
      time_zone: localZone(), organizer_id: data.userId,
    });
    if (created) router.push(`/meetings/${created.id}`, { transitionTypes: ["nav-forward"] });
    else setBusy(false);
  }
  return (
    <Modal title="New meeting" onClose={onClose}>
      {() => (
      <form onSubmit={submit} className="space-y-4">
        <Field label="Title"><input className="field" required pattern=".*\S.*" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Starts"><input className="field" type="datetime-local" required value={form.when} onChange={(e) => setForm({ ...form, when: e.target.value })} /></Field>
          <Field label="Length (minutes)"><input className="field" type="number" min={1} required value={form.duration} onChange={(e) => setForm({ ...form, duration: Number(e.target.value) })} /></Field>
        </div>
        <Attendees value={form.attendees} onChange={(attendees) => setForm((f) => ({ ...f, attendees }))} />
        <Field label="Location or link"><input className="field" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} /></Field>
        <Field label="Project"><select className="field" value={form.project} onChange={(e) => setForm({ ...form, project: e.target.value })}><option value="">None</option>{data.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        <Field label="Agenda"><textarea className="field min-h-24" value={form.agenda} onChange={(e) => setForm({ ...form, agenda: e.target.value })} /></Field>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <button className="btn-primary w-full" disabled={busy}>Create meeting</button>
      </form>
      )}
    </Modal>
  );
}
