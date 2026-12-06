"use client";
import Link from "next/link";
import { useState } from "react";
import { doesTask, isTicket, statusLabel, type Task } from "@cohivra/shared";
import { useWorkspace } from "@cohivra/shared/react";
import { dueLabel } from "@/lib/dates";
import { Icon } from "./icons";
import { PriorityTag } from "./ui";

/** The one next step for a task, as a short button. Moving into In review or Done is how work is handed in. */
export function nextStep(task: Pick<Task, "status">): { label: string; status: Task["status"] } | null {
  switch (task.status) {
    case "todo": case "backlog": return { label: "Start", status: "in_progress" };
    case "in_progress": return { label: "Submit", status: "in_review" };
    case "in_review": return { label: "Mark done", status: "done" };
    default: return null;
  }
}

/** A task as a card: what it is, when it is due, and a large button for the next step. */
export function TaskCard({ task, today }: { task: Task; today: string }) {
  const { data, update, canEdit } = useWorkspace();
  const [busy, setBusy] = useState(false);
  const project = data.projects.find((p) => p.id === task.project_id)?.name;
  const finished = task.status === "done";
  const due = finished ? null : dueLabel(task, today);
  const step = nextStep(task);
  const can = canEdit && doesTask(task, data.userId) && !!step;
  async function advance() {
    if (!step) return;
    setBusy(true);
    await update("tasks", task.id, { status: step.status });
    setBusy(false);
  }
  return (
    <li className="flex items-center gap-2 pr-3">
      <Link href={`/tasks/${task.id}`} transitionTypes={["nav-forward"]} className="row min-w-0 flex-1">
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-[0.9375rem] font-medium ${finished ? "text-muted line-through" : ""}`}>{isTicket(task) ? "Ticket · " : ""}{task.title}</span>
          <span className="block truncate text-[0.8125rem] text-muted">
            {[project, statusLabel(task.status)].filter(Boolean).join(" · ")}
            {due && <span className={due.tone}> · {due.text}</span>}
            {task.submitted_late && <span className="font-semibold text-danger"> · Submitted late</span>}
          </span>
        </span>
        <PriorityTag priority={task.priority} />
      </Link>
      {can && (
        <button type="button" className="btn-quiet min-h-11! shrink-0 px-4!" disabled={busy} aria-label={`${step!.label}: ${task.title}`} onClick={() => void advance()}>
          {step!.status === "done" && <Icon name="check" className="size-4" />}{step!.label}
        </button>
      )}
    </li>
  );
}
