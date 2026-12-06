"use client";
import { useState } from "react";
import { localDate, type Meeting, type Task } from "@cohivra/shared";
import { Icon } from "@/components/icons";
import { SectionTitle } from "@/components/ui";

const WEEK = Array.from({ length: 7 }, (_, i) => new Date(2023, 0, 1 + i).toLocaleDateString(undefined, { weekday: "short" }));
const startOf = (key: string) => new Date(`${key}T00:00`);

/**
 * The month at a glance: a dot for a meeting, a dot for a task that is due.
 * Picking a day is up to the page: it shows that day's tasks and meetings in its own lists.
 * Picking the same day again clears it.
 */
export function HomeCalendar({ meetings, tasks, selected, onSelect }: {
  meetings: Meeting[]; tasks: Task[]; selected: string | null; onSelect: (day: string | null) => void;
}) {
  const today = localDate();
  const [month, setMonth] = useState(() => startOf(selected ?? today));

  const meetingsOn = new Map<string, number>();
  for (const m of meetings) {
    if (m.status === "cancelled") continue;
    const key = localDate(new Date(m.starts_at));
    meetingsOn.set(key, (meetingsOn.get(key) ?? 0) + 1);
  }
  const tasksOn = new Map<string, Task[]>();
  for (const t of tasks) if (t.due_date) tasksOn.set(t.due_date, [...(tasksOn.get(t.due_date) ?? []), t]);

  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const length = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells = Array.from({ length: Math.ceil((first.getDay() + length) / 7) * 7 }, (_, i) => new Date(first.getFullYear(), first.getMonth(), 1 - first.getDay() + i));
  const step = (by: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + by, 1));
  const goToday = () => { setMonth(startOf(today)); onSelect(today); };

  return (
    <section aria-label="Calendar">
      <SectionTitle action={<button type="button" className="text-accent hover:underline" onClick={goToday}>Today</button>}>Calendar</SectionTitle>
      <div className="mb-1 flex items-center justify-between">
        <button type="button" aria-label="Previous month" className="grid size-10 place-items-center rounded-full text-muted hover:bg-sunken hover:text-ink" onClick={() => step(-1)}><Icon name="back" className="size-4" /></button>
        <h3 aria-live="polite" className="text-[0.9375rem] font-semibold">{month.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</h3>
        <button type="button" aria-label="Next month" className="grid size-10 place-items-center rounded-full text-muted hover:bg-sunken hover:text-ink" onClick={() => step(1)}><Icon name="forward" className="size-4" /></button>
      </div>
      <div className="grid grid-cols-7 justify-items-center gap-y-0.5 text-center" role="group" aria-label="Days">
        {WEEK.map((w) => <span key={w} aria-hidden="true" className="pb-1 text-[0.75rem] font-medium text-muted">{w.slice(0, 2)}</span>)}
        {cells.map((day) => {
          const key = localDate(day);
          const m = meetingsOn.get(key) ?? 0;
          const due = tasksOn.get(key) ?? [];
          const late = due.some((t) => t.status !== "done" && key < today);
          const isToday = key === today;
          const here = day.getMonth() === month.getMonth();
          const label = `${day.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}${m ? `, ${m} ${m === 1 ? "meeting" : "meetings"}` : ""}${due.length ? `, ${due.length} ${due.length === 1 ? "task" : "tasks"} due` : ""}`;
          return (
            <button key={key} type="button" aria-label={label} aria-pressed={key === selected} aria-current={isToday ? "date" : undefined} onClick={() => onSelect(key === selected ? null : key)}
              className={`pressable relative grid size-10 place-items-center rounded-full text-sm transition-colors ${isToday ? "bg-accent font-semibold text-accent-ink" : here ? "text-ink hover:bg-sunken" : "text-muted/60 hover:bg-sunken"} ${key === selected ? "outline-2 outline-offset-2 outline-accent" : ""}`}>
              <span className="tabular">{day.getDate()}</span>
              {(m > 0 || due.length > 0) && (
                <span aria-hidden="true" className="absolute bottom-1 flex gap-0.5">
                  {m > 0 && <i className={`size-1 rounded-full ${isToday ? "bg-accent-ink" : "bg-accent"}`} />}
                  {due.length > 0 && <i className={`size-1 rounded-full ${isToday ? "bg-accent-ink/60" : late ? "bg-danger" : "bg-muted"}`} />}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <p aria-hidden="true" className="mt-2 flex gap-4 text-[0.75rem] text-muted">
        <span className="inline-flex items-center gap-1.5"><i className="size-1.5 rounded-full bg-accent" />Meeting</span>
        <span className="inline-flex items-center gap-1.5"><i className="size-1.5 rounded-full bg-muted" />Task due</span>
        <span className="inline-flex items-center gap-1.5"><i className="size-1.5 rounded-full bg-danger" />Late</span>
      </p>
    </section>
  );
}
