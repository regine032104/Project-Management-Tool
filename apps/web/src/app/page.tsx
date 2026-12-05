"use client";
import Link from "next/link";
import { useDeferredValue, useState, ViewTransition } from "react";
import { dashboard, formatDateTime, isOverdue, progress } from "@cohivra/shared";
import { useWorkspace } from "@cohivra/shared/react";
import { Icon } from "@/components/icons";
import { TaskPanel } from "@/components/TaskPanel";
import { Empty, Glide, PageHeader, PageTransition, PriorityTag, SectionTitle } from "@/components/ui";

export default function Home() {
  const { data } = useWorkspace();
  const [open, setOpen] = useState<string | null>(null);
  // Deferred so rows can animate when work changes.
  const d = dashboard(useDeferredValue(data));
  // Each number opens the task list filtered to exactly those tasks.
  const stats = [
    { label: "Open tasks", value: d.open, icon: "tasks", href: "/projects?status=open", tint: "bg-accent text-accent-ink" },
    { label: "Overdue", value: d.overdue, icon: "alert", href: "/projects?due=overdue", tint: d.overdue ? "bg-danger text-surface" : "bg-sunken text-muted" },
    { label: "Done", value: d.done, icon: "done", href: "/projects?status=done", tint: "bg-accent-soft text-accent" },
  ] as const;
  const projectName = (id: string) => data.projects.find((p) => p.id === id)?.name;
  return (
    <PageTransition>
      <PageHeader title="Home" note="What needs your attention.">
        <Link href="/settings" aria-label="Settings" title="Settings" transitionTypes={["nav-forward"]} className="btn-quiet px-3! md:hidden"><Icon name="settings" /></Link>
      </PageHeader>
      <ul className="mb-8 grid grid-cols-3 gap-3">
        {stats.map((s) => (
          <li key={s.label}>
            <Link href={s.href} transitionTypes={["nav-forward"]} className="card pressable flex h-full flex-col gap-2 p-3.5 hover:shadow-[var(--shadow-float)] sm:p-4">
              <span className="flex items-center justify-between gap-2">
                <span className={`flex size-9 items-center justify-center rounded-full ${s.tint}`}><Icon name={s.icon} /></span>
                <span className={`tabular text-[1.75rem] font-bold leading-none ${s.label === "Overdue" && s.value ? "text-danger" : ""}`}>{s.value}</span>
              </span>
              <span className="text-[0.8125rem] font-semibold text-muted sm:text-sm">{s.label}</span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="grid gap-8 lg:grid-cols-[3fr_2fr] lg:gap-6">
        <section>
          <SectionTitle>To do next</SectionTitle>
          {d.next.length ? (
            <ul className="group-list">
              {d.next.map((t) => (
                <Glide key={t.id} id={`next-${t.id}`} still={!!open}>
                  <li>
                    <button onClick={() => setOpen(t.id)} className="row">
                      <span className="min-w-0 flex-1">
                        <span className="block text-[0.9375rem] font-medium">{t.title}</span>
                        <span className="text-[0.8125rem] text-muted">
                          {projectName(t.project_id)}
                          {t.due_date && <span className={isOverdue(t) ? "font-semibold text-danger" : ""}> · {isOverdue(t) ? "Overdue " : "Due "}{t.due_date}</span>}
                        </span>
                      </span>
                      <PriorityTag priority={t.priority} />
                      <Icon name="forward" className="size-4 text-muted" />
                    </button>
                  </li>
                </Glide>
              ))}
            </ul>
          ) : <Empty icon="done">{data.projects.length ? "No open tasks." : <>Start by <Link className="font-semibold text-accent underline" href="/projects">creating a project</Link>.</>}</Empty>}
        </section>
        <div className="space-y-8">
          <section>
            <SectionTitle>Coming meetings</SectionTitle>
            {d.upcoming.length ? (
              <ul className="group-list">
                {d.upcoming.map((m) => (
                  <li key={m.id}>
                    <Link href={`/meetings/${m.id}`} transitionTypes={["nav-forward"]} className="row">
                      <span className="min-w-0 flex-1">
                        <ViewTransition name={`meeting-${m.id}`} share="auto" default="none"><span className="block w-fit text-[0.9375rem] font-semibold">{m.title}</span></ViewTransition>
                        <span className="text-[0.8125rem] text-muted">{formatDateTime(m.starts_at)}{m.location ? ` · ${m.location}` : ""}</span>
                      </span>
                      <Icon name="forward" className="size-4 text-muted" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <Empty icon="meetings">No meetings planned.</Empty>}
          </section>
          {!!data.projects.length && (
            <section>
              <SectionTitle>Project progress</SectionTitle>
              <ul className="group-list">
                {data.projects.map((p) => {
                  const value = progress(data.tasks.filter((t) => t.project_id === p.id));
                  return (
                    <li key={p.id}>
                      <Link href={`/projects?project=${p.id}`} transitionTypes={["nav-forward"]} className="row flex-col items-stretch! gap-1.5!">
                        <span className="flex justify-between gap-3 text-[0.9375rem]"><span className="truncate font-medium">{p.name}</span><span className="tabular text-muted">{value}% done</span></span>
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
      </div>
      {open && <TaskPanel key={open} taskId={open} onClose={() => setOpen(null)} />}
    </PageTransition>
  );
}
