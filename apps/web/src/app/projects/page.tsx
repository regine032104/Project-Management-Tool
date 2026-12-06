"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useDeferredValue, useState, type CSSProperties, type DragEvent, type FormEvent } from "react";
import { archivedProjects, BOARD_GROUPS, byPosition, documentProject, DUE_FILTERS, DUPLICATE_PROJECT_NAME, filterTasks, formatDateTime, isOverdue, isTicket, kindLabel, localDate, memberName, positionFor, PRIORITIES, priorityColors, priorityLabel, projectKey, projectNameTaken, progress, statusColors, statusFilters, STATUSES, type DueFilter, type Priority, type Project, type Task, type TaskFilter, type TaskStatus } from "@cohivra/shared";
import { useWorkspace } from "@cohivra/shared/react";
import { AddPerson } from "@/components/AddPerson";
import { FileList } from "@/components/Files";
import { useOpenWork } from "@/components/useOpenWork";
import { AddRow, CellSelect, StatusBar, TableGroup } from "@/components/Board";
import { NewMeeting } from "@/components/MeetingsPanel";
import { TaskPanel } from "@/components/TaskPanel";
import { Icon } from "@/components/icons";
import { Avatar, Empty, Field, Filter, FilterBar, Glide, Modal, PageHeader, PageTransition, PriorityTag, SearchField, Segmented } from "@/components/ui";

const priorityOptions = PRIORITIES.map((p) => ({ id: p, label: priorityLabel(p) }));
const NO_FILTER: TaskFilter = { query: "", status: "", priority: "", person: "", due: "" };
const TASK_DRAG = "application/x-cohivra-task";
/** The last choice in a Person list; it opens a small window for a new name instead of picking someone. */
const ADD_PERSON = "__add_person";
const count = (n: number, noun = "task") => `${n} ${n === 1 ? noun : `${noun}s`}`;

export default function Projects() {
  const { data, update, canEdit, store } = useWorkspace();
  const asked = useSearchParams();
  const selected = asked.get("project") ?? (asked.get("status") || asked.get("due") ? "all" : "");
  const view = asked.get("view") === "kanban" ? "kanban" : "table";
  const [filter, setFilter] = useState<TaskFilter>(() => ({ ...NO_FILTER, status: (asked.get("status") ?? "") as TaskFilter["status"], due: (asked.get("due") ?? "") as DueFilter }));
  const [open, setOpen] = useState<string | null>(null);
  // The task that asked for a new person from its Person list.
  const [naming, setNaming] = useState<Task | null>(null);
  const [creating, setCreating] = useState(false);
  // The project that is waiting for a yes before it is deleted.
  const [deleting, setDeleting] = useState<string | null>(null);
  const [adding, setAdding] = useState<TaskStatus | null>(null);
  const [meetingProject, setMeetingProject] = useState("");
  const [dropTarget, setDropTarget] = useState("");
  const openWork = useOpenWork();
  // A task's name goes to where its work is done; if there is nothing to open, the quick details show instead.
  const work = (t: Task) => void openWork(t).then((opened) => { if (!opened) setOpen(t.id); });
  const everything = selected === "all";
  const project = everything ? undefined : data.projects.find((p) => p.id === selected);
  // With no project chosen, the page lists every project; choosing one opens its tasks.
  const listing = !everything && !project;
  // A project whose tasks are all done is archived by itself, with everything that belongs to it.
  const archived = archivedProjects(data);
  const archiveView = listing && asked.get("archive") === "1";
  const active = data.projects.filter((p) => !archived.has(p.id));
  const showPeople = !!data.members.length;
  // Deferred so rows and cards glide to their new place when work moves.
  const tasks = useDeferredValue(data.tasks);
  const all = project ? tasks.filter((t) => t.project_id === project.id) : tasks.filter((t) => !archived.has(t.project_id));
  const still = !!open || creating || !!adding || !!dropTarget;
  const shown = filterTasks(all, filter).sort(byPosition);
  const filtering = Object.values(filter).some(Boolean);
  const set = (patch: TaskFilter) => setFilter({ ...filter, ...patch });
  const projectName = (id: string) => data.projects.find((p) => p.id === id)?.name ?? "";

  function setBoardParam(key: "project" | "view", value: string) {
    const url = new URL(window.location.href);
    url.searchParams.set(key, value);
    window.history.replaceState(null, "", url);
  }

  function moveTask(task: Task, status: TaskStatus, before?: Task) {
    if (!canEdit || task.id === before?.id) return;
    const projectTasks = tasks.filter((t) => t.project_id === task.project_id);
    const position = positionFor(projectTasks, task.id, before?.project_id === task.project_id ? before.id : undefined);
    void update("tasks", task.id, { status, position });
  }

  function dragTask(e: DragEvent, task: Task) {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData(TASK_DRAG, task.id);
  }

  const dragOver = (target: string) => (e: DragEvent) => {
    if (!canEdit || !e.dataTransfer.types.includes(TASK_DRAG)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    setDropTarget(target);
  };
  const drop = (status: TaskStatus, before?: Task, groupStatuses?: TaskStatus[]) => (e: DragEvent) => {
    if (!canEdit || !e.dataTransfer.types.includes(TASK_DRAG)) return;
    e.preventDefault();
    e.stopPropagation();
    setDropTarget("");
    const task = all.find((t) => t.id === e.dataTransfer.getData(TASK_DRAG));
    if (task) moveTask(task, groupStatuses?.includes(task.status) ? task.status : status, before);
  };
  const columns = ["Task", ...(everything ? ["Project"] : []), ...(showPeople ? ["Person"] : []), "Status", "Priority", "Due date"];
  const widths = [...(everything ? [8] : []), ...(showPeople ? [5] : []), 8.5, 7.5, 9.5];
  const layout = { "--board-min": `${12 + widths.reduce((sum, w) => sum + w, 0)}rem`, ...Object.fromEntries(widths.map((w, i) => [`--col-${i + 2}`, `${w}rem`])) } as CSSProperties;

  const row = (t: Task, group: (typeof BOARD_GROUPS)[number], items: Task[]) => {
    const comments = data.comments.filter((c) => c.task_id === t.id).length;
    return (
      <Glide key={t.id} id={`row-${t.id}`} still={still} steady>
        <tr onDragOver={dragOver(t.id)} onDrop={drop(group.addStatus, t, group.statuses)} data-drop={dropTarget === t.id || undefined}
          className="data-[drop]:outline-2 data-[drop]:-outline-offset-2 data-[drop]:outline-accent">
          <td>
            <div className="flex items-center">
              {canEdit && <button type="button" draggable aria-label={`Reorder ${t.title}`} aria-keyshortcuts="ArrowUp ArrowDown"
                title="Drag or use the up and down arrows" className="grid h-11 w-7 shrink-0 cursor-grab place-items-center text-muted hover:text-accent active:cursor-grabbing"
                onDragStart={(e) => dragTask(e, t)} onDragEnd={() => setDropTarget("")}
                onKeyDown={(e) => {
                  if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
                  e.preventDefault();
                  const siblings = items.filter((item) => item.project_id === t.project_id);
                  const index = siblings.indexOf(t);
                  if (e.key === "ArrowUp" && index > 0) moveTask(t, t.status, siblings[index - 1]);
                  if (e.key === "ArrowDown" && index < siblings.length - 1) moveTask(t, t.status, siblings[index + 2]);
                }}>
                <Icon name="grip" className="size-4" />
              </button>}
              {/* The name opens the task's work. The small button at the end opens the quick details. */}
              <button type="button" onClick={() => work(t)} className="flex min-h-11 min-w-0 flex-1 items-center gap-2 px-2 text-left hover:text-accent">
                <span className="min-w-0 flex-1 truncate font-medium" title={t.title}>{t.title}</span>
                {!!comments && <span className="tabular rounded-full bg-accent-soft px-1.5 text-[11px] font-semibold text-accent" title={`${comments} comments`}>{comments}</span>}
              </button>
              <button type="button" aria-label={`Details of ${t.title}`} title="Details, comments and delete" onClick={() => setOpen(t.id)} className="grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-sunken hover:text-accent">
                <Icon name="settings" className="size-4" />
              </button>
            </div>
          </td>
          {everything && <td><span className="block truncate px-2 text-center text-[0.8125rem] text-muted">{projectName(t.project_id)}</span></td>}
          {showPeople && (
            <td>
              <label className="relative flex h-11 items-center justify-center">
                <Avatar name={memberName(data, t.assignee_id)} />
                <select aria-label={`Who does ${t.title}`} className="absolute inset-0 cursor-pointer opacity-0 disabled:cursor-default" disabled={!canEdit} value={t.assignee_id ?? ""} onChange={(e) => {
                  if (e.target.value === ADD_PERSON) return setNaming(t);
                  void update("tasks", t.id, { assignee_id: e.target.value || null });
                }}>
                  <option value="">Nobody yet</option>
                  {data.members.map((m) => <option key={m.user_id} value={m.user_id}>{m.full_name}</option>)}
                  {canEdit && <option value={ADD_PERSON}>+ Add a person…</option>}
                </select>
              </label>
            </td>
          )}
          <td><CellSelect label={`Status of ${t.title}`} value={t.status} colors={statusColors[t.status]} options={STATUSES} disabled={!canEdit} onChange={(s) => moveTask(t, s)} /></td>
          <td><CellSelect<Priority> label={`Priority of ${t.title}`} value={t.priority} colors={priorityColors[t.priority]} options={priorityOptions} disabled={!canEdit} onChange={(priority) => void update("tasks", t.id, { priority })} /></td>
          <td>
            <input type="date" aria-label={`Due date of ${t.title}`} className={`cell-input tabular ${isOverdue(t) ? "font-semibold text-danger" : t.due_date ? "" : "text-muted"}`} disabled={!canEdit} value={t.due_date ?? ""} onChange={(e) => void update("tasks", t.id, { due_date: e.target.value || null })} />
          </td>
        </tr>
      </Glide>
    );
  };

  const card = (t: Task) => (
    <Glide key={t.id} id={`card-${t.id}`} still={still}>
      <li draggable={canEdit} onDragStart={(e) => { dragTask(e, t); e.currentTarget.dataset.dragging = ""; }} onDragEnd={(e) => { delete e.currentTarget.dataset.dragging; setDropTarget(""); }}
        onDragOver={dragOver(t.id)} onDrop={drop(t.status, t)} data-drop={dropTarget === t.id || undefined}
        className={`rounded-xl bg-surface p-3.5 shadow-[0_1px_2px_rgb(0_0_0/0.07)] transition-[box-shadow,opacity,rotate] duration-200 hover:shadow-[var(--shadow-float)] data-dragging:rotate-1 data-dragging:opacity-40 data-[drop]:ring-2 data-[drop]:ring-accent ${canEdit ? "cursor-grab active:cursor-grabbing" : ""}`}>
        <div className="flex items-start gap-1.5">
          {canEdit && <span draggable aria-hidden="true" title="Drag to move task" className="-ml-1 flex h-7 w-6 shrink-0 items-center justify-center text-muted">
            <Icon name="grip" className="size-4" />
          </span>}
          <button type="button" onClick={() => work(t)} className="pressable block min-w-0 flex-1 text-left">
            {(everything || t.due_date) && <span className={`tabular block text-xs font-medium ${isOverdue(t) ? "text-danger" : "text-muted"}`}>{[everything && projectName(t.project_id), t.due_date && `Due ${t.due_date}`].filter(Boolean).join(" · ")}</span>}
            <span className="mt-1 block text-[0.9375rem] font-semibold leading-snug">{t.title}</span>
          </button>
          <button type="button" aria-label={`Details of ${t.title}`} title="Details, comments and delete" onClick={() => setOpen(t.id)} className="grid size-8 shrink-0 place-items-center rounded-full text-muted hover:bg-sunken hover:text-accent">
            <Icon name="settings" className="size-4" />
          </button>
        </div>
        <div className="mt-2.5 flex items-center justify-between gap-2">
          <PriorityTag priority={t.priority} />
          {showPeople && <Avatar name={memberName(data, t.assignee_id)} />}
        </div>
        {canEdit && (
          <div className="mt-2.5 overflow-hidden rounded-lg">
            <CellSelect label={`Move ${t.title}`} value={t.status} colors={statusColors[t.status]} options={STATUSES} onChange={(s) => moveTask(t, s)} />
          </div>
        )}
      </li>
    </Glide>
  );

  return (
    <PageTransition>
      <PageHeader title={project?.name ?? (everything ? "All tasks" : archiveView ? "Archive" : "Projects")}
        back={!listing ? (project && archived.has(project.id) ? { href: "/projects?archive=1", label: "Archive" } : { href: "/projects", label: "Projects" }) : archiveView ? { href: "/projects", label: "Projects" } : undefined}
        note={!data.projects.length ? undefined : archiveView ? "A project moves here by itself once all its tasks are done." : listing ? count(active.length, "project")
          : [project?.description, project && archived.has(project.id) && "Archived: all tasks are done", `${progress(all)}% done`].filter(Boolean).join(" · ")}>
        {listing && !archiveView && !!data.projects.length && (
          <>
            <Link href="/projects?archive=1" transitionTypes={["nav-forward"]} className="btn-quiet"><Icon name="archive" className="size-4" />Archive{archived.size ? ` (${archived.size})` : ""}</Link>
            <Link href="/projects?project=all" transitionTypes={["nav-forward"]} className="btn-quiet"><Icon name="tasks" className="size-4" />View all tasks</Link>
          </>
        )}
        {/* On a project's board, New project sits beside Table and Kanban instead. */}
        {((listing && !archiveView) || !data.projects.length) && canEdit && <button className={data.projects.length ? "btn-quiet" : "btn-primary"} onClick={() => setCreating(true)}><Icon name="plus" className="size-4" />New project</button>}
      </PageHeader>
      {!data.projects.length ? <Empty icon="projects">Create a project to start listing your tasks.</Empty> : archiveView ? (
        <ArchiveList onDelete={setDeleting} onOpenTask={work} />
      ) : listing ? (
        active.length ? <ProjectTable projects={active} onDelete={setDeleting} /> : <Empty icon="archive">Every project is finished. <Link className="font-semibold text-accent underline" href="/projects?archive=1">Open the archive</Link>.</Empty>
      ) : (
        <>
          <div className="mb-5">
            <div className="flex flex-wrap items-center gap-3 pb-4">
              <Segmented label="Board view" value={view} onChange={(mode) => setBoardParam("view", mode)} options={[{ id: "table", label: "Table" }, { id: "kanban", label: "Kanban" }]} />
              {project && <Link href={`/meetings?project=${encodeURIComponent(project.id)}`} className="btn-quiet"><Icon name="meetings" className="size-4" />Workspace</Link>}
              {project && canEdit && <button type="button" className="btn-quiet" onClick={() => setMeetingProject(project.id)}><Icon name="plus" className="size-4" />New meeting</button>}
              {canEdit && <button type="button" className="btn-quiet" onClick={() => setCreating(true)}><Icon name="plus" className="size-4" />New project</button>}
            </div>
            <div className="flex flex-wrap items-start gap-x-3">
              <FilterBar active={filtering} onClear={() => setFilter(NO_FILTER)}>
                <div className="w-56 max-w-full"><SearchField label="Search tasks" placeholder="Search tasks" value={filter.query ?? ""} onChange={(e) => set({ query: e.target.value })} /></div>
                <Filter label="Status" value={filter.status ?? ""} onChange={(v) => set({ status: v as TaskFilter["status"] })} options={statusFilters(filter.status)} />
                <Filter label="Priority" value={filter.priority ?? ""} onChange={(v) => set({ priority: v as Priority | "" })} options={[{ id: "", label: "Any priority" }, ...priorityOptions]} />
                <Filter label="Due date" value={filter.due ?? ""} onChange={(v) => set({ due: v as DueFilter })} options={DUE_FILTERS} />
                {showPeople && <Filter label="Person" value={filter.person ?? ""} onChange={(v) => set({ person: v })} options={[{ id: "", label: "Anyone" }, ...data.members.map((m) => ({ id: m.user_id, label: m.full_name }))]} />}
              </FilterBar>
            </div>
          </div>
          <div key={`${project?.id ?? "all"}-${view}`} className="rise">
            {filtering && !shown.length ? <Empty icon="search">No tasks match these filters.</Empty> : view === "table" ? (
              <div className="space-y-6" style={layout}>
                {BOARD_GROUPS.map((group) => {
                  const items = shown.filter((t) => group.statuses.includes(t.status));
                  if (filtering && !items.length) return null;
                  return (
                    <TableGroup key={group.id} title={group.title} color={group.color} count={count(items.length)} columns={columns}
                      dropZone={{ active: dropTarget === group.id, onDragOver: dragOver(group.id), onDrop: drop(group.addStatus, undefined, group.statuses) }}
                      footer={<tr>{columns.map((c) => <td key={c} className={c === "Task" ? "board-note" : undefined}>{c === "Task" ? `${progress(items)}% done` : c === "Status" ? <StatusBar tasks={items} /> : null}</td>)}</tr>}>
                      {items.map((item) => row(item, group, items))}
                      {!project && !items.length && <tr><td colSpan={columns.length} className="board-note">No tasks.</td></tr>}
                      {canEdit && project && <AddRow label="Add a task" span={columns.length} onOpen={() => setAdding(group.addStatus)} />}
                    </TableGroup>
                  );
                })}
              </div>
            ) : (
              <div aria-label="Kanban board" className="-mx-4 grid snap-x snap-mandatory scroll-px-4 auto-cols-[minmax(16rem,1fr)] grid-flow-col gap-3 overflow-x-auto px-4 pb-3 md:mx-0 md:snap-none md:auto-cols-[minmax(13rem,1fr)] md:px-0 xl:auto-cols-[minmax(12rem,1fr)]">
                  {STATUSES.map((column) => {
                    const items = shown.filter((t) => t.status === column.id);
                    return (
                      <section key={column.id} aria-label={column.label} onDragOver={dragOver(column.id)} onDrop={drop(column.id)}
                        data-drop={dropTarget === column.id || undefined} className="min-h-64 snap-start rounded-2xl bg-sunken/70 data-[drop]:bg-accent-soft">
                        <h2 className="flex items-center gap-2 border-b border-line px-3.5 py-2 text-[0.9375rem] font-bold">
                          <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: statusColors[column.id].bg }} />
                          <span className="flex-1">{column.label}</span><span className="tabular text-sm text-muted">{items.length}</span>
                        </h2>
                        <ul className="space-y-2.5 p-2.5">{items.map(card)}</ul>
                        {canEdit && <button type="button" aria-label={`Add task to ${column.label}`} onClick={() => setAdding(column.id)}
                          className="btn-quiet mx-2.5 mb-2.5"><Icon name="plus" className="size-4" />Add task</button>}
                      </section>
                    );
                  })}
              </div>
            )}
          </div>
        </>
      )}
      {open && <TaskPanel key={open} taskId={open} onClose={() => setOpen(null)} />}
      {naming && (
        <Modal title="Add a person" onClose={() => setNaming(null)}>
          {(close) => (
            <div className="space-y-3">
              <p className="text-sm text-muted">Type a name, or several separated by commas. The last one is given “{naming.title}”.</p>
              {store.mode === "local"
                ? <AddPerson label="Name" onAddedMany={(ids) => { void update("tasks", naming.id, { assignee_id: ids[ids.length - 1] }); close(); }} />
                : <p className="text-sm">People join online. <Link className="font-semibold text-accent underline" href="/settings">Add them in Settings</Link>.</p>}
            </div>
          )}
        </Modal>
      )}
      {deleting && <DeleteProject key={deleting} projectId={deleting} onClose={() => setDeleting(null)} />}
      {creating && <NewProject onClose={() => setCreating(false)} onCreated={(id) => setBoardParam("project", id)} />}
      {adding && <NewTask projectId={project?.id ?? data.projects[0]?.id ?? ""} status={adding} priority={filter.priority || "medium"}
        assigneeId={filter.person || ""} onClose={() => setAdding(null)} />}
      {meetingProject && <NewMeeting projectId={meetingProject} onClose={() => setMeetingProject("")} />}
    </PageTransition>
  );
}

function NewTask({ projectId, status, priority, assigneeId, onClose }: {
  projectId: string; status: TaskStatus; priority: Priority; assigneeId: string; onClose: () => void;
}) {
  const { data, insert, error } = useWorkspace();
  const [form, setForm] = useState({ title: "", projectId, status, priority, assigneeId, due: "" });
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent, close: () => void) {
    e.preventDefault();
    if (busy || !form.title.trim()) return;
    setBusy(true);
    const created = await insert("tasks", { title: form.title.trim(), project_id: form.projectId, status: form.status,
      priority: form.priority, assignee_id: form.assigneeId || null, due_date: form.due || null });
    setBusy(false);
    if (created) close();
  }
  return (
    <Modal title="New task" onClose={onClose}>
      {(close) => (
        <form onSubmit={(e) => void submit(e, close)} className="space-y-4">
          <Field label="Task name"><input autoFocus required className="field" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
          <Field label="Project"><select required className="field" value={form.projectId} onChange={(e) => setForm({ ...form, projectId: e.target.value })}>
            {data.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Status"><select className="field" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as TaskStatus })}>
              {STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select></Field>
            <Field label="Priority"><select className="field" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as Priority })}>
              {priorityOptions.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select></Field>
            <Field label="Assigned to"><select className="field" value={form.assigneeId} onChange={(e) => setForm({ ...form, assigneeId: e.target.value })}>
              <option value="">Unassigned</option>
              {data.members.map((m) => <option key={m.user_id} value={m.user_id}>{m.full_name}</option>)}
            </select></Field>
            <Field label="Due date"><input type="date" className="field" value={form.due} onChange={(e) => setForm({ ...form, due: e.target.value })} /></Field>
          </div>
          {/* Someone new can be added here and is picked straight away. */}
          <AddPerson label="Add people" onAddedMany={(ids) => setForm((f) => ({ ...f, assigneeId: ids[ids.length - 1] }))} />
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <button className="btn-primary w-full" disabled={busy || !form.title.trim()}>Create task</button>
        </form>
      )}
    </Modal>
  );
}

const PROJECT_STATES = {
  empty: { label: "No tasks", colors: null },
  new: { label: "Not started", colors: statusColors.todo },
  progress: { label: "In progress", colors: statusColors.in_progress },
  done: { label: "Done", colors: statusColors.done },
} as const;

/** A project has no status or due date of its own: both come from its tasks. The due date is when the last task is due. */
function summarize(tasks: Task[], today: string) {
  const done = tasks.filter((t) => t.status === "done").length;
  const dates = tasks.flatMap((t) => (t.due_date ? [t.due_date] : [])).sort();
  const state: keyof typeof PROJECT_STATES = !tasks.length ? "empty" : done === tasks.length ? "done"
    : tasks.some((t) => t.status !== "todo" && t.status !== "backlog") ? "progress" : "new";
  return { total: tasks.length, state, value: progress(tasks), late: tasks.filter((t) => isOverdue(t, today)).length, due: dates.at(-1) ?? null };
}

/** Every project on one line: its status, last due date, number of tasks and progress. */
function ProjectTable({ projects, onDelete }: { projects: Project[]; onDelete: (id: string) => void }) {
  const { data, canEdit } = useWorkspace();
  const router = useRouter();
  const today = localDate();
  const rows = projects.map((p) => ({ ...p, tasks: data.tasks.filter((t) => t.project_id === p.id) }));
  const layout = { "--board-min": "46rem", "--col-2": "8.5rem", "--col-3": "9rem", "--col-4": "8rem", "--col-5": "11rem", "--col-6": canEdit ? "3.5rem" : "0rem" } as CSSProperties;
  return (
    <div className="board-scroll rise" style={layout}>
      <table className="board" aria-label="Projects">
        <thead><tr>
          <th scope="col">Project</th><th scope="col">Status</th><th scope="col">Due date</th><th scope="col">Tasks</th><th scope="col">Progress</th>
          <th scope="col"><span className="sr-only">Actions</span></th>
        </tr></thead>
        <tbody>
          {rows.map((p) => {
            const s = summarize(p.tasks, today);
            const state = PROJECT_STATES[s.state];
            const open = () => router.push(`/projects?project=${p.id}`, { transitionTypes: ["nav-forward"] });
            const overdue = !!s.due && s.state !== "done" && s.due < today;
            return (
              <tr key={p.id} onClick={open} style={{ "--group": state.colors?.bg ?? "var(--c-line)" } as CSSProperties} className="cursor-pointer hover:[&>td]:bg-sunken/40">
                <td>
                  <Link href={`/projects?project=${p.id}`} transitionTypes={["nav-forward"]} onClick={(e) => e.stopPropagation()} className="flex min-h-16 min-w-0 items-center gap-3 px-3 py-2 hover:text-accent">
                    <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-accent-soft text-[11px] font-bold tracking-wide text-accent">
                      {(p.key || p.name).slice(0, 3).toUpperCase()}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[0.9375rem] font-semibold">{p.name}</span>
                      <span className="block truncate text-[0.8125rem] font-normal text-muted">{p.description || "No description"}</span>
                    </span>
                  </Link>
                </td>
                <td>{state.colors
                  ? <span className="cell-label min-h-16" style={{ background: state.colors.bg, color: state.colors.ink }}>{state.label}</span>
                  : <span className="cell-label min-h-16 font-medium text-muted">{state.label}</span>}</td>
                <td className="tabular text-center">{s.due
                  ? <span className={overdue ? "font-semibold text-danger" : ""} title={overdue ? "The last task is past its due date" : undefined}>{new Date(`${s.due}T00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</span>
                  : <span className="text-muted">No date</span>}</td>
                <td className="text-center">
                  <span className="tabular block leading-tight">{count(s.total)}</span>
                  {s.late > 0 && <span className="tabular block text-xs font-semibold leading-tight text-danger">{s.late} overdue</span>}
                </td>
                <td>
                  <div className="flex items-center gap-2 px-3">
                    <span role="progressbar" aria-label={`${p.name} progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={s.value} className="block h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-sunken">
                      <span className="bar-fill block h-full bg-accent" style={{ scale: `${s.value / 100} 1` }} />
                    </span>
                    <span className="tabular w-9 shrink-0 text-right text-[0.8125rem] text-muted">{s.value}%</span>
                  </div>
                </td>
                <td className="text-center">
                  {canEdit && (
                    <button type="button" aria-label={`Delete ${p.name}`} title="Delete project" onClick={(e) => { e.stopPropagation(); onDelete(p.id); }}
                      className="inline-grid size-10 place-items-center rounded-full text-muted transition-colors hover:bg-danger-soft hover:text-danger">
                      <Icon name="trash" className="size-[1.125rem]" />
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Finished projects, each one opening to the work that belongs to it. */
function ArchiveList({ onDelete, onOpenTask }: { onDelete: (id: string) => void; onOpenTask: (task: Task) => void }) {
  const { data, canEdit } = useWorkspace();
  const archived = archivedProjects(data);
  const projects = data.projects.filter((p) => archived.has(p.id));
  if (!projects.length) return <Empty icon="archive">Nothing is archived yet. A project moves here by itself once every one of its tasks is done.</Empty>;
  const rowClass = "flex min-h-10 w-full items-baseline justify-between gap-3 rounded-lg px-2 py-1.5 text-left text-[0.9375rem] hover:bg-sunken/60";
  const links = (title: string, items: { id: string; href?: string; open?: () => void; label: string; note?: string }[]) => !!items.length && (
    <section>
      <h3 className="mb-1 text-[0.8125rem] font-semibold text-muted">{title} · {items.length}</h3>
      <ul>{items.map((item) => {
        const inside = <><span className="min-w-0 truncate">{item.label}</span>{item.note && <span className="shrink-0 text-[0.8125rem] text-muted">{item.note}</span>}</>;
        return <li key={item.id}>{item.href
          ? <Link href={item.href} transitionTypes={["nav-forward"]} className={rowClass}>{inside}</Link>
          : <button type="button" onClick={item.open} className={rowClass}>{inside}</button>}</li>;
      })}</ul>
    </section>
  );
  return (
    <ul className="group-list rise">
      {projects.map((p) => {
        const mine = data.tasks.filter((t) => t.project_id === p.id);
        const tickets = mine.filter(isTicket);
        const ticketIds = new Set(tickets.map((t) => t.id));
        const pages = data.pages.filter((page) => !(page.task_id && ticketIds.has(page.task_id)) && documentProject(page, data.meetings) === p.id);
        const meetings = data.meetings.filter((m) => m.project_id === p.id);
        const meetingIds = new Set(meetings.map((m) => m.id));
        const taskIds = new Set(mine.map((t) => t.id));
        // Files kept for the project itself, for one of its tasks or for one of its meetings.
        const files = data.documents.filter((d) => d.project_id === p.id || (d.task_id && taskIds.has(d.task_id)) || (d.meeting_id && meetingIds.has(d.meeting_id)));
        return (
          <li key={p.id}>
            <details className="group">
              <summary className="row cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                <Icon name="forward" className="size-4 shrink-0 text-muted transition-[rotate] duration-200 group-open:rotate-90" />
                <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-accent-soft text-[11px] font-bold tracking-wide text-accent">{(p.key || p.name).slice(0, 3).toUpperCase()}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[0.9375rem] font-semibold">{p.name}</span>
                  <span className="block truncate text-[0.8125rem] text-muted">{[count(mine.length), pages.length && count(pages.length, "document"), meetings.length && count(meetings.length, "meeting")].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="shrink-0 rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent">Done</span>
              </summary>
              <div className="space-y-4 pb-4 pl-12 pr-3">
                <Link href={`/projects?project=${p.id}`} transitionTypes={["nav-forward"]} className="btn-quiet"><Icon name="projects" className="size-4" />Open the board</Link>
                {links("Tasks", mine.filter((t) => !isTicket(t)).sort((a, b) => a.number - b.number).map((t) => ({ id: t.id, open: () => onOpenTask(t), label: t.title, note: [data.comments.some((c) => c.task_id === t.id) && "Comments", t.due_date && `Due ${t.due_date}`].filter(Boolean).join(" · ") })))}
                {links("Tickets", tickets.map((t) => ({ id: t.id, href: `/tickets/${t.id}`, label: t.title })))}
                {links("Documents", pages.map((page) => ({ id: page.id, href: `/documents/${page.id}`, label: page.title, note: kindLabel(page.kind) })))}
                {links("Meetings", meetings.map((m) => ({ id: m.id, href: `/meetings/${m.id}`, label: m.title, note: formatDateTime(m.starts_at) })))}
                {!!files.length && <section><h3 className="mb-1 text-[0.8125rem] font-semibold text-muted">Files · {files.length}</h3><FileList files={files} /></section>}
                {canEdit && <button type="button" className="btn-danger" onClick={() => onDelete(p.id)}><Icon name="trash" className="size-4" />Delete project</button>}
              </div>
            </details>
          </li>
        );
      })}
    </ul>
  );
}

/** Asks first, and says what goes with the project and what stays. */
function DeleteProject({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const { data, remove } = useWorkspace();
  const [busy, setBusy] = useState(false);
  const project = data.projects.find((p) => p.id === projectId);
  const tasks = data.tasks.filter((t) => t.project_id === projectId);
  const taskIds = new Set(tasks.map((t) => t.id));
  const documents = data.pages.filter((p) => p.task_id && taskIds.has(p.task_id)).length;
  const comments = data.comments.filter((c) => taskIds.has(c.task_id)).length;
  const sprints = data.sprints.filter((s) => s.project_id === projectId).length;
  const goes = [
    tasks.length && count(tasks.length, "task"), documents && count(documents, "task document"),
    comments && count(comments, "comment"), sprints && count(sprints, "sprint"),
  ].filter(Boolean);
  if (!project) return null;
  return (
    <Modal title="Delete project" onClose={onClose}>
      {(close) => (
        <div className="space-y-4">
          <p className="text-[0.9375rem]">Are you sure you want to delete <strong>{project.name}</strong>? All the information inside it will be deleted for good{goes.length ? <>: {goes.join(", ")}, with their saved versions</> : ""}. This cannot be undone.</p>
          <p className="text-sm text-muted">Meetings, files, references and other documents are kept, but they will no longer belong to this project.</p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" className="btn-quiet" autoFocus onClick={close}>Keep project</button>
            <button type="button" className="btn-danger" disabled={busy} onClick={() => {
              setBusy(true);
              void remove("projects", project.id).then((done) => { if (done) close(); else setBusy(false); });
            }}><Icon name="trash" className="size-4" />Delete project</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function NewProject({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { data, insert, error, fail } = useWorkspace();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  async function submit(e: FormEvent, close: () => void) {
    e.preventDefault();
    if (projectNameTaken(data.projects, name)) {
      fail(new Error(DUPLICATE_PROJECT_NAME));
      return;
    }
    const created = await insert("projects", { name: name.trim(), description, key: projectKey(name, data.projects.map((p) => p.key)) });
    if (created) { onCreated(created.id); close(); }
  }
  return (
    <Modal title="New project" onClose={onClose}>
      {(close) => (
      <form onSubmit={(e) => void submit(e, close)} className="space-y-4">
        <Field label="Name"><input className="field" required pattern=".*\S.*" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Description (optional)"><textarea className="field" value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <button className="btn-primary w-full">Create project</button>
      </form>
      )}
    </Modal>
  );
}
