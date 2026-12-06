"use client";
import { useState } from "react";
import { archivedProjects, doesTask, isOverdue, localDate, type Task } from "@cohivra/shared";
import { useWorkspace } from "@cohivra/shared/react";
import { TaskCard } from "@/components/PhoneTasks";
import { Empty, PageHeader, PageTransition, Segmented } from "@/components/ui";

type View = "mine" | "overdue" | "all" | "done";
const byDue = (a: Task, b: Task) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999");

/** Every task as simple cards with a quick button for the next step. Works on a phone and on a computer. */
export default function Tasks() {
  const { data } = useWorkspace();
  const [view, setView] = useState<View>("mine");
  const today = localDate();
  const archived = archivedProjects(data);
  const all = data.tasks.filter((t) => !archived.has(t.project_id));
  const open = all.filter((t) => t.status !== "done");
  const shown = (view === "mine" ? open.filter((t) => t.assignee_id === data.userId || (!t.assignee_id && data.members.length <= 1))
    : view === "overdue" ? open.filter((t) => isOverdue(t, today))
    : view === "done" ? all.filter((t) => t.status === "done")
    : open).sort(byDue);
  const overdue = open.filter((t) => isOverdue(t, today) && doesTask(t, data.userId)).length;
  return (
    <PageTransition>
      <PageHeader title="Tasks" note={overdue ? `${overdue} overdue` : "Update a task with one tap."} />
      <div className="mb-4 flex overflow-x-auto">
        <Segmented label="Show" value={view} onChange={setView} options={[{ id: "mine", label: "Mine" }, { id: "overdue", label: "Overdue" }, { id: "all", label: "All open" }, { id: "done", label: "Done" }]} />
      </div>
      {shown.length ? <ul className="group-list mx-auto max-w-3xl">{shown.map((t) => <TaskCard key={t.id} task={t} today={today} />)}</ul>
        : <Empty icon="done">{view === "overdue" ? "Nothing is overdue." : view === "done" ? "No finished tasks yet." : "No tasks here yet."}</Empty>}
    </PageTransition>
  );
}
