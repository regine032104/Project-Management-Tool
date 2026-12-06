"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { doesTask, formatWhen, isTicket, localDate, memberName, priorityLabel, statusLabel, submissionResult, type Task } from "@cohivra/shared";
import { useWorkspace } from "@cohivra/shared/react";
import { Comments } from "@/components/Comments";
import { Icon } from "@/components/icons";
import { nextStep } from "@/components/PhoneTasks";
import { TaskPanel } from "@/components/TaskPanel";
import { Empty, PageHeader, PageTransition } from "@/components/ui";
import { useOpenWork } from "@/components/useOpenWork";
import { dueLabel } from "@/lib/dates";

/** One address for a task, whatever device opens it. Notifications link here. */
export default function TaskPage() {
  const { id } = useParams<{ id: string }>();
  const { data } = useWorkspace();
  const router = useRouter();
  const task = data.tasks.find((t) => t.id === id);
  // Tickets have their own full page.
  useEffect(() => { if (task && isTicket(task)) router.replace(`/tickets/${task.id}`); }, [task, router]);
  return (
    <PageTransition>
      {task ? (isTicket(task) ? null : <Detail key={task.id} task={task} />)
        : <Empty icon="tasks">This task is no longer available to you. It may have been deleted, or you may no longer have access to it. <Link className="font-semibold text-accent underline" href="/tasks" transitionTypes={["nav-back"]}>Back to tasks</Link></Empty>}
    </PageTransition>
  );
}

function Detail({ task }: { task: Task }) {
  const { data, update, canEdit } = useWorkspace();
  const openWork = useOpenWork();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const project = data.projects.find((p) => p.id === task.project_id);
  const step = nextStep(task);
  const can = canEdit && doesTask(task, data.userId);
  const result = submissionResult(task, data.workspace.time_zone);
  const due = task.status === "done" ? null : dueLabel(task, localDate());
  const zone = data.workspace.time_zone;
  async function advance() {
    if (!step) return;
    setBusy(true);
    await update("tasks", task.id, { status: step.status });
    setBusy(false);
  }
  return (
    <>
      <PageHeader title={task.title} note={[project?.name, statusLabel(task.status)].filter(Boolean).join(" · ")} back={{ href: "/tasks", label: "Tasks" }} />
      <div className="mx-auto max-w-2xl space-y-6">
        {result && (
          <p role="status" className={`rounded-2xl px-4 py-3 text-sm ${result.late ? "bg-danger-soft text-danger" : "bg-signal-soft text-signal"}`}>
            <span className="block font-semibold">{result.title}</span>{result.detail}
          </p>
        )}
        <dl className="group-list divide-y divide-line">
          <Fact label="Status">{statusLabel(task.status)}</Fact>
          <Fact label="Priority">{priorityLabel(task.priority)}</Fact>
          <Fact label="Due">{task.due_date ? <>{task.due_date}{due && <span className={due.tone}> · {due.text}</span>}</> : "No due date"}</Fact>
          {task.start_at && <Fact label="Starts">{formatWhen(Date.parse(task.start_at), zone ?? undefined)}</Fact>}
          <Fact label="Assigned to">{task.assignee_id ? memberName(data, task.assignee_id) : "Nobody yet"}</Fact>
        </dl>
        {task.description && <p className="whitespace-pre-wrap text-[0.9375rem]">{task.description}</p>}
        <div className="flex flex-wrap gap-2">
          {can && step && <button type="button" className="btn-primary min-h-12 flex-1" disabled={busy} onClick={() => void advance()}>{step.label}</button>}
          <button type="button" className="btn-quiet min-h-12 flex-1" onClick={() => void openWork(task).then((opened) => { if (!opened) setEditing(true); })}><Icon name="documents" className="size-4" />Documentation</button>
          <button type="button" className="btn-quiet min-h-12 flex-1" onClick={() => setEditing(true)}><Icon name="settings" className="size-4" />{canEdit ? "Edit details" : "Details"}</button>
        </div>
        <Comments taskId={task.id} />
      </div>
      {editing && <TaskPanel taskId={task.id} onClose={() => setEditing(false)} />}
    </>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <div className="flex min-h-12 items-center justify-between gap-4 px-4 py-2 text-[0.9375rem]"><dt className="text-muted">{label}</dt><dd className="min-w-0 text-right font-medium">{children}</dd></div>;
}
