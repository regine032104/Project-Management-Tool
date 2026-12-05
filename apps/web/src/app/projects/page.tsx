"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useDeferredValue, useState, type CSSProperties, type DragEvent, type FormEvent } from "react";
import { BOARD_GROUPS, byPosition, DUE_FILTERS, DUPLICATE_PROJECT_NAME, filterTasks, isOverdue, memberName, positionFor, PRIORITIES, priorityColors, priorityLabel, projectKey, projectNameTaken, progress, statusColors, STATUSES, type DueFilter, type Priority, type Task, type TaskFilter, type TaskStatus } from "@cohivra/shared";
import { useWorkspace } from "@cohivra/shared/react";
import { AddRow, CellSelect, StatusBar, TableGroup } from "@/components/Board";
import { NewMeeting } from "@/components/MeetingsPanel";
import { TaskPanel } from "@/components/TaskPanel";
import { Icon } from "@/components/icons";
import { Avatar, Empty, Field, Filter, FilterBar, Glide, Modal, PageHeader, PageTransition, PriorityTag, SearchField, Segmented } from "@/components/ui";
import { downloadSharePage } from "@/lib/share";

const priorityOptions = PRIORITIES.map((p) => ({ id: p, label: priorityLabel(p) }));
const NO_FILTER: TaskFilter = { query: "", status: "", priority: "", person: "", due: "" };
const TASK_DRAG = "application/x-cohivra-task";

export default function Projects() {
  const { data, store, insert, update, fail, canEdit } = useWorkspace();
  const asked = useSearchParams();
  const selected = asked.get("project") ?? (asked.get("status") || asked.get("due") ? "all" : "");
  const view = asked.get("view") === "kanban" ? "kanban" : "table";
  const [filter, setFilter] = useState<TaskFilter>(() => ({ ...NO_FILTER, status: (asked.get("status") ?? "") as TaskFilter["status"], due: (asked.get("due") ?? "") as DueFilter }));
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [adding, setAdding] = useState<TaskStatus | null>(null);
  const [meetingProject, setMeetingProject] = useState("");
  const [dropTarget, setDropTarget] = useState("");
  const everything = selected === "all";
  const project = everything ? undefined : data.projects.find((p) => p.id === selected) ?? data.projects[0];
  const showPeople = !!data.members.length;
  // Deferred so rows and cards glide to their new place when work moves.
  const tasks = useDeferredValue(data.tasks);
  const all = project ? tasks.filter((t) => t.project_id === project.id) : tasks;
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
  const add = async (title: string, status: TaskStatus) =>
    !!project && !!(await insert("tasks", { project_id: project.id, title, status, assignee_id: filter.person || null, priority: filter.priority || "medium" }));

  const columns = ["Task", ...(everything ? ["Project"] : []), ...(showPeople ? ["Person"] : []), "Status", "Priority", "Due date"];
  const widths = [...(everything ? [8] : []), ...(showPeople ? [5] : []), 8.5, 7.5, 9.5];
  const layout = { "--board-min": `${12 + widths.reduce((sum, w) => sum + w, 0)}rem`, ...Object.fromEntries(widths.map((w, i) => [`--col-${i + 2}`, `${w}rem`])) } as CSSProperties;
  const count = (n: number) => `${n} ${n === 1 ? "task" : "tasks"}`;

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
              <button type="button" onClick={() => setOpen(t.id)} className="flex min-h-11 min-w-0 flex-1 items-center gap-2 px-2 text-left hover:text-accent">
                <span className="min-w-0 flex-1 truncate font-medium" title={t.title}>{t.title}</span>
                {!!comments && <span className="tabular rounded-full bg-accent-soft px-1.5 text-[11px] font-semibold text-accent" title={`${comments} comments`}>{comments}</span>}
              </button>
            </div>
          </td>
          {everything && <td><span className="block truncate px-2 text-center text-[0.8125rem] text-muted">{projectName(t.project_id)}</span></td>}
          {showPeople && (
            <td>
              <label className="relative flex h-11 items-center justify-center">
                <Avatar name={memberName(data, t.assignee_id)} />
                <select aria-label={`Who does ${t.title}`} className="absolute inset-0 cursor-pointer opacity-0 disabled:cursor-default" disabled={!canEdit} value={t.assignee_id ?? ""} onChange={(e) => void update("tasks", t.id, { assignee_id: e.target.value || null })}>
                  <option value="">Nobody yet</option>
                  {data.members.map((m) => <option key={m.user_id} value={m.user_id}>{m.full_name}</option>)}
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
        className={`card p-3.5 shadow-[0_1px_2px_rgb(0_0_0/0.07)] transition-[box-shadow,opacity,rotate] duration-200 hover:shadow-[var(--shadow-float)] data-dragging:rotate-1 data-dragging:opacity-40 data-[drop]:ring-2 data-[drop]:ring-accent ${canEdit ? "cursor-grab active:cursor-grabbing" : ""}`}>
        <div className="flex items-start gap-1.5">
          {canEdit && <span draggable aria-hidden="true" title="Drag to move task" className="-ml-1 flex h-7 w-6 shrink-0 items-center justify-center text-muted">
            <Icon name="grip" className="size-4" />
          </span>}
          <button type="button" onClick={() => setOpen(t.id)} className="pressable block min-w-0 flex-1 text-left">
            {(everything || t.due_date) && <span className={`tabular block text-xs font-medium ${isOverdue(t) ? "text-danger" : "text-muted"}`}>{[everything && projectName(t.project_id), t.due_date && `Due ${t.due_date}`].filter(Boolean).join(" · ")}</span>}
            <span className="mt-1 block text-[0.9375rem] font-semibold leading-snug">{t.title}</span>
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
      <PageHeader title={project?.name ?? (everything ? "All projects" : "Projects")} note={data.projects.length ? [project?.description, `${progress(all)}% done`].filter(Boolean).join(" · ") : undefined}>
        {project && <Link href={`/meetings?project=${encodeURIComponent(project.id)}`} className="btn-quiet"><Icon name="meetings" className="size-4" />Workspace</Link>}
        {project && canEdit && <button type="button" className="btn-quiet" onClick={() => setMeetingProject(project.id)}><Icon name="plus" className="size-4" />New meeting</button>}
        {project && <button className="btn-quiet" title="Download a view-only copy of this project" onClick={() => void downloadSharePage(data, store, { projects: [project.id], meetings: [], references: false }, false, project.name).catch(fail)}><Icon name="share" className="size-4" />Share</button>}
        {canEdit && <button className={data.projects.length ? "btn-quiet" : "btn-primary"} onClick={() => setCreating(true)}><Icon name="plus" className="size-4" />New project</button>}
      </PageHeader>
      {!data.projects.length ? <Empty icon="projects">Create a project to start listing your tasks.</Empty> : (
        <>
          <div className="card mb-5 border border-line">
            <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
              <select aria-label="Project" className="field w-auto max-w-full font-semibold sm:max-w-64" value={project?.id ?? "all"} onChange={(e) => setBoardParam("project", e.target.value)}>
                <option value="all">All projects</option>
                {data.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <Segmented label="Board view" value={view} onChange={(mode) => setBoardParam("view", mode)} options={[{ id: "table", label: "Table" }, { id: "kanban", label: "Kanban" }]} />
            </div>
            <div className="flex flex-wrap items-start gap-x-3 px-3 pt-3">
              {canEdit && <button className="btn-primary mb-4 shrink-0" onClick={() => setAdding(STATUSES.find(({ id }) => id === filter.status)?.id ?? "todo")}><Icon name="plus" className="size-4" />New task</button>}
              <FilterBar active={filtering} onClear={() => setFilter(NO_FILTER)}>
                <div className="w-56 max-w-full"><SearchField label="Search tasks" placeholder="Search tasks" value={filter.query ?? ""} onChange={(e) => set({ query: e.target.value })} /></div>
                <Filter label="Status" value={filter.status ?? ""} onChange={(v) => set({ status: v as TaskFilter["status"] })} options={[{ id: "", label: "Any status" }, { id: "open", label: "Not done" }, ...STATUSES]} />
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
                      {canEdit && project && <AddRow label="Add a task" span={columns.length} onAdd={(title) => add(title, group.addStatus)} />}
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
                        data-drop={dropTarget === column.id || undefined} className="min-h-64 snap-start rounded-2xl border border-line bg-sunken/70 data-[drop]:border-accent data-[drop]:bg-accent-soft">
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
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <button className="btn-primary w-full" disabled={busy || !form.title.trim()}>Create task</button>
        </form>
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
