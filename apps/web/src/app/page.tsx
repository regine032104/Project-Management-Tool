"use client";
import Link from "next/link";
import { useDeferredValue, useState, ViewTransition } from "react";
import { archivedProjects, dashboard, isOverdue, localDate, progress, statusLabel, type Task } from "@cohivra/shared";
import { useWorkspace } from "@cohivra/shared/react";
import { HomeCalendar } from "@/components/HomeCalendar";
import { Icon } from "@/components/icons";
import { TaskPanel } from "@/components/TaskPanel";
import { useOpenWork } from "@/components/useOpenWork";
import { Empty, Glide, PageHeader, PageTransition, PriorityTag, SectionTitle } from "@/components/ui";

const SHOWN_MEETINGS = 4;
const DAY = 86_400_000;
// The order tasks are listed in: where the work is, from not started to finished.
const ORDER = ["todo", "in_progress", "in_review", "backlog", "done"];
const byStatus = (a: Task, b: Task) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999");

/** How far off a due date is, in the words a person would use. */
function dueLabel(task: Task, today: string): { text: string; tone: string } | null {
  if (!task.due_date) return null;
  const days = Math.round((Date.parse(`${task.due_date}T00:00`) - Date.parse(`${today}T00:00`)) / DAY);
  if (days < 0) return { text: days === -1 ? "Overdue since yesterday" : `Overdue by ${-days} days`, tone: "font-semibold text-danger" };
  if (days === 0) return { text: "Due today", tone: "font-semibold text-accent" };
  if (days === 1) return { text: "Due tomorrow", tone: "" };
  const date = new Date(`${task.due_date}T00:00`);
  return { text: `Due ${date.toLocaleDateString(undefined, days < 7 ? { weekday: "long" } : { month: "short", day: "numeric" })}`, tone: "" };
}

export default function Home() {
  const { data } = useWorkspace();
  const [open, setOpen] = useState<string | null>(null);
  // The day picked on the calendar. While one is picked, the lists show only that day.
  const [day, setDay] = useState<string | null>(null);
  const openWork = useOpenWork();
  // Deferred so rows can animate when work changes.
  const d = dashboard(useDeferredValue(data));
  // Finished projects are in the archive, so they are left out here.
  const archived = archivedProjects(data);
  const active = data.projects.filter((p) => !archived.has(p.id));
  const done = data.tasks.filter((t) => t.status === "done" && !archived.has(t.project_id)).length;
  const today = localDate();
  const dueToday = d.next.filter((t) => t.due_date === today).length;
  const projectName = (id: string) => data.projects.find((p) => p.id === id)?.name;
  // Each count opens the task list filtered to exactly those tasks.
  const counts = [
    { label: "open", value: d.open, href: "/projects?status=open", alert: false },
    { label: "overdue", value: d.overdue, href: "/projects?due=overdue", alert: d.overdue > 0 },
    { label: "done", value: done, href: "/projects?status=done", alert: false },
    { label: active.length === 1 ? "project" : "projects", value: active.length, href: "/projects", alert: false },
  ];
  const note = !data.projects.length ? "Start with your first project."
    : [d.overdue && `${d.overdue} overdue`, dueToday && `${dueToday} due today`].filter(Boolean).join(" · ") || (d.open ? `${d.open} open ${d.open === 1 ? "task" : "tasks"}, none urgent.` : "You are all caught up.");
  const calendarMeetings = data.meetings.filter((m) => !(m.project_id && archived.has(m.project_id)));
  const calendarTasks = data.tasks.filter((t) => !archived.has(t.project_id));
  const dayName = day ? new Date(`${day}T00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }) : "";
  // With no day picked: every task. With a day: what is due that day. Either way: To do, In progress, In review, then Done.
  const next = (day ? calendarTasks.filter((t) => t.due_date === day) : [...calendarTasks]).sort(byStatus);
  const meetings = day
    ? calendarMeetings.filter((m) => m.status !== "cancelled" && localDate(new Date(m.starts_at)) === day).sort((a, b) => a.starts_at.localeCompare(b.starts_at))
    : d.upcoming.filter((m) => !(m.project_id && archived.has(m.project_id))).slice(0, SHOWN_MEETINGS);
  const openTask = (t: Task) => void openWork(t).then((opened) => { if (!opened) setOpen(t.id); });
  return (
    <PageTransition>
      {/* On a wide screen Home fits the window and does not scroll; the long lists scroll inside themselves. On a phone the page scrolls as usual. */}
      <div className="lg:flex lg:h-[calc(100dvh-5.5rem)] lg:flex-col">
      <PageHeader title="Home" note={note}>
        <Link href="/settings" aria-label="Settings" title="Settings" transitionTypes={["nav-forward"]} className="btn-quiet px-3! md:hidden"><Icon name="settings" /></Link>
      </PageHeader>
      <ul aria-label="Totals" className="mb-9 flex flex-wrap gap-2 lg:mb-6 lg:shrink-0">
        {counts.map((c) => (
          <li key={c.label}>
            <Link href={c.href} transitionTypes={["nav-forward"]}
              className={`pressable inline-flex min-h-10 items-center gap-1.5 rounded-full px-4 text-[0.9375rem] transition-colors ${c.alert ? "bg-danger-soft text-danger hover:brightness-95" : "bg-sunken text-muted hover:bg-accent-soft hover:text-accent"}`}>
              <span className={`tabular font-bold ${c.alert ? "" : "text-ink"}`}>{c.value}</span>{c.label}
            </Link>
          </li>
        ))}
      </ul>
      {/* On a phone: calendar, tasks, meetings, progress, so a picked day shows its lists right below it. On a wide screen: tasks and progress on the left, calendar and meetings on the right. */}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-8 gap-y-9 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:grid-rows-[minmax(0,1fr)] lg:items-stretch">
        <div className="contents lg:-mx-3 lg:flex lg:min-h-0 lg:flex-col lg:gap-6 lg:overflow-y-auto lg:px-3">
        <section aria-label={day ? `Tasks due ${dayName}` : "Task projects"} className="order-2 lg:order-none lg:flex lg:min-h-48 lg:flex-1 lg:flex-col">
          <SectionTitle action={day ? <button type="button" className="text-accent hover:underline" onClick={() => setDay(null)}>Show all</button> : undefined}>{day ? `Due on ${dayName}` : "Task projects"}</SectionTitle>
          {next.length ? (
            <ul className="group-list max-h-[28rem] overflow-y-auto overscroll-contain lg:max-h-none lg:min-h-0 lg:flex-1" tabIndex={0} aria-label="Tasks, scrollable">
              {next.map((t) => {
                const finished = t.status === "done";
                const due = finished ? null : dueLabel(t, today);
                return (
                  <Glide key={t.id} id={`next-${t.id}`} still={!!open}>
                    <li>
                      <button onClick={() => openTask(t)} className="row">
                        <span className="min-w-0 flex-1">
                          <span className={`block truncate text-[0.9375rem] font-medium ${finished ? "text-muted line-through" : ""}`}>{t.title}</span>
                          <span className="block truncate text-[0.8125rem] text-muted">
                            {[projectName(t.project_id), statusLabel(t.status)].filter(Boolean).join(" · ")}
                            {due && <span className={due.tone}> · {due.text}</span>}
                          </span>
                        </span>
                        <PriorityTag priority={t.priority} />
                        <Icon name="forward" className="size-4 shrink-0 text-muted" />
                      </button>
                    </li>
                  </Glide>
                );
              })}
            </ul>
          ) : day ? <Empty icon="calendar">Nothing is due on this day.</Empty>
            : <Empty icon="done">{data.projects.length ? "No tasks yet." : <>Start by <Link className="font-semibold text-accent underline" href="/projects">creating a project</Link>.</>}</Empty>}
        </section>
        {!!active.length && (
          <section className="order-4 lg:order-none lg:shrink-0">
            <SectionTitle action={<Link className="text-accent hover:underline" href="/projects" transitionTypes={["nav-forward"]}>All projects</Link>}>Project progress</SectionTitle>
            <ul className="group-list overscroll-contain lg:max-h-[11.5rem] lg:overflow-y-auto" tabIndex={0} aria-label="Projects, scrollable">
              {active.map((p) => {
                const mine = data.tasks.filter((t) => t.project_id === p.id);
                const value = progress(mine);
                const finished = mine.filter((t) => t.status === "done").length;
                const late = mine.filter((t) => isOverdue(t, today)).length;
                return (
                  <li key={p.id}>
                    <Link href={`/projects?project=${p.id}`} transitionTypes={["nav-forward"]} className="row flex-col items-stretch! gap-1.5!">
                      <span className="flex items-baseline justify-between gap-3 text-[0.9375rem]">
                        <span className="truncate font-medium">{p.name}</span>
                        <span className="tabular shrink-0 text-[0.8125rem] text-muted">
                          {late > 0 && <span className="mr-2 font-semibold text-danger">{late} overdue</span>}
                          {mine.length ? `${finished} of ${mine.length} done` : "No tasks yet"}
                        </span>
                      </span>
                      <span role="progressbar" aria-label={`${p.name} progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} className="block h-2 overflow-hidden rounded-full bg-sunken">
                        <span className="bar-fill block h-full bg-accent" style={{ scale: `${value / 100} 1` }} />
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        </div>
        <div className="contents lg:-mx-3 lg:flex lg:min-h-0 lg:flex-col lg:gap-6 lg:overflow-y-auto lg:px-3">
        <div className="order-1 lg:order-none lg:shrink-0">
          <HomeCalendar meetings={calendarMeetings} tasks={calendarTasks} selected={day} onSelect={setDay} />
        </div>
        <section className="order-3 lg:order-none lg:flex lg:min-h-36 lg:flex-1 lg:flex-col">
          <SectionTitle action={<Link className="text-accent hover:underline" href="/meetings" transitionTypes={["nav-forward"]}>Workspace</Link>}>{day ? `Meetings on ${dayName}` : "Coming meetings"}</SectionTitle>
          {meetings.length ? (
            <ul className="group-list overscroll-contain lg:min-h-0 lg:flex-1 lg:overflow-y-auto" tabIndex={0} aria-label="Meetings, scrollable">
              {meetings.map((m) => {
                const start = new Date(m.starts_at);
                return (
                  <li key={m.id}>
                    <Link href={`/meetings/${m.id}`} transitionTypes={["nav-forward"]} className="row">
                      <span aria-hidden="true" className="flex w-10 shrink-0 flex-col items-center leading-none">
                        <span className="text-[0.6875rem] font-semibold uppercase tracking-wide text-accent">{start.toLocaleDateString(undefined, { month: "short" })}</span>
                        <span className="tabular mt-1 text-xl font-bold">{start.getDate()}</span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <ViewTransition name={`meeting-${m.id}`} share="auto" default="none"><span className="block w-fit max-w-full truncate text-[0.9375rem] font-semibold">{m.title}</span></ViewTransition>
                        <span className="block truncate text-[0.8125rem] text-muted">{start.toLocaleDateString(undefined, { weekday: "short" })}, {start.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}{m.location ? ` · ${m.location}` : ""}</span>
                      </span>
                      <Icon name="forward" className="size-4 shrink-0 text-muted" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : day ? <p className="py-2 text-[0.9375rem] text-muted">No meetings on this day. <Link className="font-semibold text-accent hover:underline" href="/meetings">Plan one</Link>.</p>
            : <p className="py-2 text-[0.9375rem] text-muted">No meetings planned. <Link className="font-semibold text-accent hover:underline" href="/meetings">Plan one</Link>.</p>}
        </section>
        </div>
      </div>
      </div>
      {open && <TaskPanel key={open} taskId={open} onClose={() => setOpen(null)} />}
    </PageTransition>
  );
}
