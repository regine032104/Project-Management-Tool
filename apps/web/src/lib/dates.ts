import type { Task } from "@cohivra/shared";

const DAY = 86_400_000;

/** How far off a due date is, in the words a person would use. */
export function dueLabel(task: Pick<Task, "due_date">, today: string): { text: string; tone: string } | null {
  if (!task.due_date) return null;
  const days = Math.round((Date.parse(`${task.due_date}T00:00`) - Date.parse(`${today}T00:00`)) / DAY);
  if (days < 0) return { text: days === -1 ? "Overdue since yesterday" : `Overdue by ${-days} days`, tone: "font-semibold text-danger" };
  if (days === 0) return { text: "Due today", tone: "font-semibold text-accent" };
  if (days === 1) return { text: "Due tomorrow", tone: "" };
  const date = new Date(`${task.due_date}T00:00`);
  return { text: `Due ${date.toLocaleDateString(undefined, days < 7 ? { weekday: "long" } : { month: "short", day: "numeric" })}`, tone: "" };
}

/** An ISO moment as the value a `datetime-local` input wants, in this device's time. */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The other way: what a `datetime-local` input holds, as an ISO moment (or null when empty). */
export function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
