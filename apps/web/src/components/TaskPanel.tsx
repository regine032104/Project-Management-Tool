"use client";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { isTicket, PRIORITIES, priorityLabel, STATUSES, type Task } from "@cohivra/shared";
import { useWorkspace } from "@cohivra/shared/react";
import { Comments } from "./Comments";
import { Icon } from "./icons";
import { Field, Modal } from "./ui";

export function TaskPanel({ taskId, onClose }: { taskId: string; onClose: () => void }) {
  const { data, update, remove, insert, canEdit } = useWorkspace();
  const task = data.tasks.find((t) => t.id === taskId);
  const [edits, setEdits] = useState<Partial<Task>>({});
  const router = useRouter();
  if (!task) return null;
  const value = { ...task, ...edits };
  const set = (patch: Partial<Task>) => setEdits({ ...edits, ...patch });
  const page = data.pages.find((p) => p.task_id === task.id);
  const ticket = isTicket(task);
  const showPeople = data.members.length > 1;

  async function save(e: FormEvent, close: () => void) {
    e.preventDefault();
    if (!Object.keys(edits).length || (await update("tasks", taskId, edits))) close();
  }
  /** Opens the full-page writing space for this task, saving what was typed here first. */
  async function openWriting() {
    if (!task || (Object.keys(edits).length && !(await update("tasks", taskId, edits)))) return;
    if (ticket) return router.push(`/tickets/${taskId}`, { transitionTypes: ["nav-forward"] });
    const target = page ?? (await insert("pages", { title: value.title, kind: "task", project_id: task.project_id, task_id: taskId, created_by: data.userId }));
    if (target) router.push(`/documents/${target.id}`, { transitionTypes: ["nav-forward"] });
  }

  return (
    <Modal title={ticket ? "Ticket" : "Task"} onClose={onClose}>
      {(close) => (
      <>
      <form onSubmit={(e) => void save(e, close)}>
        <fieldset disabled={!canEdit} className="space-y-4">
          <Field label="Title"><input className="field" required value={value.title} onChange={(e) => set({ title: e.target.value })} /></Field>
          {!ticket && <Field label="Details"><textarea className="field min-h-24" value={value.description} onChange={(e) => set({ description: e.target.value })} /></Field>}
          {(canEdit || page || ticket) && <button type="button" className="btn-quiet w-full" onClick={() => void openWriting()}><Icon name={ticket ? "tickets" : "documents"} className="size-4" />{ticket ? "Open full ticket" : page ? "Open documentation" : "Write documentation"}</button>}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Status"><select className="field" value={value.status} onChange={(e) => set({ status: e.target.value as Task["status"] })}>{STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></Field>
            <Field label="Priority"><select className="field" value={value.priority} onChange={(e) => set({ priority: e.target.value as Task["priority"] })}>{PRIORITIES.map((p) => <option key={p} value={p}>{priorityLabel(p)}</option>)}</select></Field>
            <Field label="Due date"><input className="field" type="date" value={value.due_date ?? ""} onChange={(e) => set({ due_date: e.target.value || null })} /></Field>
            {showPeople && <Field label="Assigned to"><select className="field" value={value.assignee_id ?? ""} onChange={(e) => set({ assignee_id: e.target.value || null })}><option value="">Nobody yet</option>{data.members.map((m) => <option key={m.user_id} value={m.user_id}>{m.full_name}</option>)}</select></Field>}
          </div>
          {canEdit && (
            <div className="flex justify-between">
              <button type="button" className="btn-danger" onClick={async () => { if (window.confirm("Delete this task and its comments?") && (await remove("tasks", taskId))) close(); }}><Icon name="trash" className="size-4" />Delete</button>
              <button className="btn-primary">Save</button>
            </div>
          )}
        </fieldset>
      </form>
      <div className="mt-6 border-t border-line pt-4"><Comments taskId={taskId} /></div>
      </>
      )}
    </Modal>
  );
}
