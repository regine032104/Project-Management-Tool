"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { archivedProjects, doesTask, isOverdue, localDate, progress, type Meeting, type Task } from "@cohivra/shared";
import { useWorkspace } from "@cohivra/shared/react";
import { Icon } from "./icons";
import { NotificationItem, useNotifications } from "./Notifications";
import { TaskCard } from "./PhoneTasks";
import { Empty, PageTransition, SectionTitle } from "./ui";

const WEEK = 7;
const joinUrl = (m: Pick<Meeting, "video_link">) => (m.video_link && /^https?:\/\//i.test(m.video_link) ? m.video_link : null);
const byDue = (a: Task, b: Task) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999");

/** The phone's Home: what needs doing now, then what is coming. Planning in detail stays on the computer. */
export function PhoneHome() {
  const { data } = useWorkspace();
  const { items, unread } = useNotifications();
  // The time is kept in state and refreshed every minute, so "today" and the meeting list stay right on a phone left open.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(timer); }, []);
  const today = localDate(new Date(now));
  const weekEnd = localDate(new Date(now + WEEK * 86_400_000));
  const archived = archivedProjects(data);
  const live = data.tasks.filter((t) => !archived.has(t.project_id) && t.status !== "done" && t.status !== "backlog" && doesTask(t, data.userId));
  const overdue = live.filter((t) => isOverdue(t, today)).sort(byDue);
  const dueToday = live.filter((t) => t.due_date === today).sort(byDue);
  const soon = live.filter((t) => t.due_date && t.due_date > today && t.due_date <= weekEnd).sort(byDue);
  const active = data.projects.filter((p) => !archived.has(p.id));
  const meetings = data.meetings
    .filter((m) => m.status !== "cancelled" && !(m.project_id && archived.has(m.project_id)) && Date.parse(m.starts_at) + m.duration_minutes * 60_000 > now)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
    .slice(0, 3);
  const latest = (items ?? []).filter((n) => !n.read_at).slice(0, 3);
  const note = !data.projects.length ? "Start with your first project on a computer."
    : [overdue.length && `${overdue.length} overdue`, dueToday.length && `${dueToday.length} due today`].filter(Boolean).join(" · ") || "Nothing urgent. You are on track.";

  return (
    <PageTransition>
      <header className="mb-5">
        <p className="text-[0.8125rem] font-semibold uppercase tracking-wide text-muted">{new Date(now).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</p>
        <h1 className="mt-0.5 text-[2rem] font-bold leading-tight tracking-[-0.025em]">Today</h1>
        <p className={`mt-1 text-[0.9375rem] ${overdue.length ? "font-medium text-danger" : "text-muted"}`}>{note}</p>
      </header>

      {latest.length > 0 && (
        <section aria-label="New notifications" className="mb-7">
          <SectionTitle action={<Link className="text-accent hover:underline" href="/notifications">{unread > latest.length ? `All ${unread} unread` : "See all"}</Link>}>New for you</SectionTitle>
          <ul className="group-list">{latest.map((n) => <NotificationItem key={n.id} n={n} />)}</ul>
        </section>
      )}

      {overdue.length > 0 && (
        <section aria-label="Overdue" className="mb-7">
          <SectionTitle>Overdue</SectionTitle>
          <ul className="group-list">{overdue.map((t) => <TaskCard key={t.id} task={t} today={today} />)}</ul>
        </section>
      )}

      <section aria-label="Due today" className="mb-7">
        <SectionTitle>Due today</SectionTitle>
        {dueToday.length ? <ul className="group-list">{dueToday.map((t) => <TaskCard key={t.id} task={t} today={today} />)}</ul>
          : <Empty icon="done">Nothing is due today.</Empty>}
      </section>

      {soon.length > 0 && (
        <section aria-label="Upcoming deadlines" className="mb-7">
          <SectionTitle action={<Link className="text-accent hover:underline" href="/tasks">All tasks</Link>}>Coming up this week</SectionTitle>
          <ul className="group-list">{soon.slice(0, 5).map((t) => <TaskCard key={t.id} task={t} today={today} />)}</ul>
        </section>
      )}

      <section aria-label="Meetings" className="mb-7">
        <SectionTitle action={<Link className="text-accent hover:underline" href="/meetings">All meetings</Link>}>Meetings</SectionTitle>
        {meetings.length ? (
          <ul className="group-list">
            {meetings.map((m) => {
              const start = new Date(m.starts_at);
              const link = joinUrl(m);
              return (
                <li key={m.id} className="flex items-center gap-2 pr-3">
                  <Link href={`/meetings/${m.id}`} transitionTypes={["nav-forward"]} className="row min-w-0 flex-1">
                    <span aria-hidden="true" className="flex w-10 shrink-0 flex-col items-center leading-none">
                      <span className="text-[0.6875rem] font-semibold uppercase tracking-wide text-accent">{start.toLocaleDateString(undefined, { month: "short" })}</span>
                      <span className="tabular mt-1 text-xl font-bold">{start.getDate()}</span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[0.9375rem] font-semibold">{m.title}</span>
                      <span className="block truncate text-[0.8125rem] text-muted">{start.toLocaleDateString(undefined, { weekday: "short" })}, {start.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}{m.location ? ` · ${m.location}` : ""}</span>
                    </span>
                  </Link>
                  {link && <a href={link} target="_blank" rel="noopener noreferrer" className="btn-primary min-h-11! shrink-0 px-4!">Join</a>}
                </li>
              );
            })}
          </ul>
        ) : <Empty icon="calendar">No meetings coming up.</Empty>}
      </section>

      {!!active.length && (
        <section aria-label="Project progress" className="mb-7">
          <SectionTitle action={<Link className="text-accent hover:underline" href="/projects">Projects</Link>}>Project progress</SectionTitle>
          <ul className="group-list">
            {active.map((p) => {
              const mine = data.tasks.filter((t) => t.project_id === p.id);
              const value = progress(mine);
              const late = mine.filter((t) => isOverdue(t, today)).length;
              return (
                <li key={p.id}>
                  <Link href={`/projects?project=${p.id}`} transitionTypes={["nav-forward"]} className="row flex-col items-stretch! gap-1.5!">
                    <span className="flex items-baseline justify-between gap-3 text-[0.9375rem]">
                      <span className="truncate font-medium">{p.name}</span>
                      <span className="tabular shrink-0 text-[0.8125rem] text-muted">{late > 0 && <span className="mr-2 font-semibold text-danger">{late} overdue</span>}{value}%</span>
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

      <p className="flex items-start gap-2 rounded-2xl bg-sunken px-4 py-3 text-[0.8125rem] text-muted"><Icon name="projects" className="mt-0.5 size-4 shrink-0" />Planning projects, sprints and the calendar is easier on a computer. It is the same account and the same records.</p>
    </PageTransition>
  );
}
