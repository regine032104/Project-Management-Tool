"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDeferredValue, useState, type FormEvent } from "react";
import { archivedProjects, isTicket, memberName, PRIORITIES, priorityLabel, projectKey, STATUSES, statusColors, statusLabel, type Task } from "@cohivra/shared";
import { useWorkspace } from "@cohivra/shared/react";
import { CellLabel } from "@/components/Board";
import { Icon } from "@/components/icons";
import { Empty, Field, Filter, FilterBar, Glide, Modal, PageHeader, PageTransition, PriorityTag, SearchField, Segmented } from "@/components/ui";

type View = "open" | "done" | "all";

export default function Tickets() {
  const { data, remove, canEdit } = useWorkspace();
  const [view, setView] = useState<View>("open");
  const [query, setQuery] = useState("");
  const [project, setProject] = useState("");
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const [person, setPerson] = useState("");
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const tasks = useDeferredValue(data.tasks);
  // Tickets of a finished project are in the archive.
  const archived = archivedProjects(data);
  const pages = useDeferredValue(data.pages);
  const text = (t: Task) => `${t.title} ${t.description} ${pages.find((p) => p.task_id === t.id && p.kind === "ticket")?.excerpt ?? ""}`.toLowerCase();
  const shown = tasks
    .filter((t) => isTicket(t) && (project || !archived.has(t.project_id)) && (view === "all" || (view === "done") === (t.status === "done")) && (!project || t.project_id === project)
      && (!status || t.status === status) && (!priority || t.priority === priority) && (!person || (t.assignee_id ?? "none") === person)
      && text(t).includes(query.trim().toLowerCase()))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const filtering = !!(query || project || status || priority || person);

  async function deleteTicket(ticket: Task) {
    if (!window.confirm(`Delete “${ticket.title}” and its details and comments? Attached files stay in Documents.`)) return;
    setDeleting(true);
    await remove("tasks", ticket.id);
    setDeleting(false);
  }

  return (
    <PageTransition>
      <PageHeader title="Tickets" note="Report a problem or ask for a change, with screenshots.">
        {canEdit && <button className="btn-primary" onClick={() => setCreating(true)}><Icon name="plus" className="size-4" />New ticket</button>}
      </PageHeader>
      <div className="mb-4 flex">
        <Segmented label="Show" value={view} onChange={(v) => { setView(v); setStatus(""); }} options={[{ id: "open", label: "Open" }, { id: "done", label: "Done" }, { id: "all", label: "All" }]} />
      </div>
      <FilterBar active={filtering} onClear={() => { setQuery(""); setProject(""); setStatus(""); setPriority(""); setPerson(""); }}>
        <SearchField label="Search tickets" placeholder="Search tickets" className="max-w-64" value={query} onChange={(e) => setQuery(e.target.value)} />
        {!!data.projects.length && <Filter label="Project" value={project} onChange={setProject} options={[{ id: "", label: "All projects" }, ...data.projects.filter((p) => !archived.has(p.id)).map((p) => ({ id: p.id, label: p.name }))]} />}
        {view !== "done" && <Filter label="Status" value={status} onChange={setStatus} options={[{ id: "", label: "Any status" }, ...STATUSES.filter((s) => view === "all" || s.id !== "done")]} />}
        <Filter label="Priority" value={priority} onChange={setPriority} options={[{ id: "", label: "Any priority" }, ...PRIORITIES.map((p) => ({ id: p, label: priorityLabel(p) }))]} />
        {data.members.length > 1 && <Filter label="Person" value={person} onChange={setPerson} options={[{ id: "", label: "Anyone" }, { id: "none", label: "Nobody yet" }, ...data.members.map((m) => ({ id: m.user_id, label: m.full_name }))]} />}
      </FilterBar>
      {shown.length ? (
        <ul className="group-list">
          {shown.map((t) => {
            const parent = data.projects.find((p) => p.id === t.project_id);
            return (
              <Glide key={t.id} id={`ticket-${t.id}`} still={creating} steady>
                <li className="flex items-center">
                  <Link href={`/tickets/${t.id}`} transitionTypes={["nav-forward"]} className="row min-w-0 flex-1">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[0.9375rem] font-semibold">{t.title}</span>
                      <span className="block truncate text-[0.8125rem] text-muted">{[parent && `${parent.key}-${t.number}`, parent?.name, t.assignee_id && memberName(data, t.assignee_id), t.due_date && `due ${t.due_date}`].filter(Boolean).join(" · ")}</span>
                    </span>
                    <PriorityTag priority={t.priority} />
                    <span className="w-20 shrink-0 overflow-hidden rounded-md sm:w-24"><CellLabel colors={statusColors[t.status]}>{statusLabel(t.status)}</CellLabel></span>
                  </Link>
                  {canEdit && (
                    <button type="button" aria-label={`Delete ticket ${t.title}`} title="Delete ticket" className="btn-danger mr-2 shrink-0 px-3!"
                      disabled={deleting} onClick={() => void deleteTicket(t)}>
                      <Icon name="trash" className="size-4" />
                    </button>
                  )}
                </li>
              </Glide>
            );
          })}
        </ul>
      ) : <Empty icon="tickets">{filtering ? "No tickets match these filters." : view === "done" ? "No finished tickets yet." : "No open tickets."}</Empty>}
      {creating && <NewTicket projectId={project} onClose={() => setCreating(false)} />}
    </PageTransition>
  );
}

function NewTicket({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const { data, insert, error } = useWorkspace();
  const router = useRouter();
  const [form, setForm] = useState({ title: "", project: projectId || data.projects[0]?.id || "", priority: "medium" as Task["priority"], assignee: "" });
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    // A first ticket should not require setting up a project beforehand.
    const project = form.project || data.projects[0]?.id || (await insert("projects", { name: "General", key: projectKey("General", []) }))?.id;
    const ticket = project && (await insert("tasks", { title: form.title.trim(), project_id: project, type: "bug", priority: form.priority, assignee_id: form.assignee || null }));
    if (ticket) router.push(`/tickets/${ticket.id}`, { transitionTypes: ["nav-forward"] });
    else setBusy(false);
  }
  return (
    <Modal title="New ticket" onClose={onClose}>
      {() => (
        <form onSubmit={submit} className="space-y-4">
          <Field label="Title"><input className="field" required pattern=".*\S.*" placeholder="Improve dashboard layout" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
          {!!data.projects.length && <Field label="Project"><select className="field" value={form.project} onChange={(e) => setForm({ ...form, project: e.target.value })}>{data.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Priority"><select className="field" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as Task["priority"] })}>{PRIORITIES.map((p) => <option key={p} value={p}>{priorityLabel(p)}</option>)}</select></Field>
            {data.members.length > 1 && <Field label="Assigned to"><select className="field" value={form.assignee} onChange={(e) => setForm({ ...form, assignee: e.target.value })}><option value="">Nobody yet</option>{data.members.map((m) => <option key={m.user_id} value={m.user_id}>{m.full_name}</option>)}</select></Field>}
          </div>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <button className="btn-primary w-full" disabled={busy}>Create and add details</button>
        </form>
      )}
    </Modal>
  );
}
