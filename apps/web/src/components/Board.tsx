"use client";
import { useState, type CSSProperties, type DragEventHandler, type ReactNode } from "react";
import { groupColors, statusColors, STATUSES, type GroupColor, type Task } from "@cohivra/shared";
import { Icon } from "./icons";

interface Colors { bg: string; ink: string }

/** A collapsible, color-coded table group. `children` are table rows. */
export function TableGroup({ title, color, count, columns, closed, children, footer, dropZone }: {
  title: string; color: GroupColor; count: string; columns: string[]; closed?: boolean; children: ReactNode; footer?: ReactNode;
  dropZone?: { active: boolean; onDragOver: DragEventHandler<HTMLElement>; onDrop: DragEventHandler<HTMLElement> };
}) {
  const [open, setOpen] = useState(!closed);
  return (
    <section style={{ "--group": groupColors[color] } as CSSProperties} className="rounded-xl data-[drop]:ring-2 data-[drop]:ring-accent"
      data-drop={dropZone?.active || undefined} onDragOver={dropZone?.onDragOver} onDrop={dropZone?.onDrop}>
      <h2>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="pressable flex min-h-11 items-center gap-1.5 pr-2 text-left md:min-h-9">
          <Icon name="forward" className={`size-4 text-[var(--group)] transition-[rotate] duration-200 ${open ? "rotate-90" : ""}`} />
          <span className="text-lg font-bold tracking-[-0.01em] text-[var(--group)]">{title}</span>
          <span className="tabular text-[0.8125rem] font-medium text-muted">{count}</span>
        </button>
      </h2>
      {open && (
        <div className="board-scroll rise">
          <table className="board" aria-label={title}>
            <thead><tr>{columns.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
            <tbody>{children}</tbody>
            {footer && <tfoot>{footer}</tfoot>}
          </table>
        </div>
      )}
    </section>
  );
}

/** A full-cell colored value that is also the control for changing it. */
export function CellSelect<V extends string>({ label, value, colors, options, disabled, onChange }: {
  label: string; value: V; colors: Colors; options: { id: V; label: string }[]; disabled?: boolean; onChange: (v: V) => void;
}) {
  return (
    <select aria-label={label} className="cell-select" style={{ backgroundColor: colors.bg, color: colors.ink }} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as V)}>
      {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
    </select>
  );
}

export function CellLabel({ colors, children }: { colors: Colors; children: ReactNode }) {
  return <span className="cell-label" style={{ backgroundColor: colors.bg, color: colors.ink }}>{children}</span>;
}

/** How a group's items are spread across statuses. */
export function StatusBar({ tasks }: { tasks: Task[] }) {
  const parts = STATUSES.map((s) => ({ ...s, count: tasks.filter((t) => t.status === s.id).length })).filter((s) => s.count);
  const summary = parts.map((p) => `${p.label} ${p.count}`).join(", ") || "No items";
  return (
    <div role="img" aria-label={summary} title={summary} className="mx-1.5 flex h-5 overflow-hidden rounded bg-sunken">
      {parts.map((p) => <span key={p.id} className="transition-[flex-grow] duration-500 ease-[var(--ease-glide)]" style={{ flexGrow: p.count, backgroundColor: statusColors[p.id].bg }} />)}
    </div>
  );
}

/** The "add" line at the foot of a group. It opens the New task window, where the person, date and the rest can be set. */
export function AddRow({ label, span, onOpen }: { label: string; span: number; onOpen: () => void }) {
  return (
    <tr className="add-row">
      <td colSpan={span}>
        <button type="button" onClick={onOpen} className="sticky left-0 flex min-h-11 w-[min(30rem,80vw)] items-center gap-2 px-3 text-left text-base text-muted hover:text-ink md:text-sm">
          <Icon name="plus" className="size-4 shrink-0" />{label}
        </button>
      </td>
    </tr>
  );
}
