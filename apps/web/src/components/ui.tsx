"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, ViewTransition, type InputHTMLAttributes, type PointerEvent, type ReactNode } from "react";
import { initials, type Priority } from "@cohivra/shared";
import { Icon, type IconName } from "./icons";

const PAGE_MOTION = { "nav-forward": "push", "nav-back": "pop", default: "tab" };

/** Wraps a page so navigation animates: crossfade between sections, push and pop within one. */
export function PageTransition({ children }: { children: ReactNode }) {
  return (
    <ViewTransition enter={PAGE_MOTION} exit={PAGE_MOTION} update="none" default="none">
      <div>{children}</div>
    </ViewTransition>
  );
}

/**
 * Lets one list item glide to its new place, or arrive and leave, when deferred data changes.
 * Set `still` while a sheet is open, because transition layers paint above dialogs.
 * Set `steady` on rows with controls: an edit inside the row then animates nothing, because input made
 * during a transition would be ignored.
 */
export function Glide({ id, still, steady, children }: { id: string; still?: boolean; steady?: boolean; children: ReactNode }) {
  const move = still ? "none" : "auto";
  return (
    <ViewTransition name={id} share={move} update={steady ? "none" : move} enter={still ? "none" : "arrive"} exit={still ? "none" : "leave"} default="none">
      {children}
    </ViewTransition>
  );
}

/** Large title that hands over to a compact translucent bar once it scrolls away. */
export function PageHeader({ title, note, back, morph, children }: { title: string; note?: string; back?: { href: string; label: string }; morph?: string; children?: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const heading = ref.current;
    if (!heading) return;
    const observer = new IntersectionObserver(([entry]) => setScrolled(!entry.isIntersecting));
    observer.observe(heading);
    return () => observer.disconnect();
  }, []);
  const heading = <h1 ref={ref} className="w-fit text-[2.125rem] font-bold leading-[1.15] tracking-[-0.025em]">{title}</h1>;
  return (
    <header className="mb-6">
      <div aria-hidden="true" className="navbar material" data-shown={scrolled}><span className="truncate">{title}</span></div>
      {back && (
        <Link href={back.href} transitionTypes={["nav-back"]} className="pressable -ml-1.5 mb-1 inline-flex min-h-11 items-center gap-0.5 pr-2 text-[0.9375rem] font-medium text-accent md:min-h-8">
          <Icon name="back" />{back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          {morph ? <ViewTransition name={morph} share="auto" default="none">{heading}</ViewTransition> : heading}
          {note && <p className="mt-1 text-[0.9375rem] text-muted">{note}</p>}
        </div>
        {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
      </div>
    </header>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  if (!action) return <h2 className="mb-2.5 text-xl font-bold tracking-[-0.015em]">{children}</h2>;
  return (
    <div className="mb-2.5 flex items-baseline justify-between gap-3">
      <h2 className="text-xl font-bold tracking-[-0.015em]">{children}</h2>
      <span className="text-[0.9375rem] font-medium">{action}</span>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="eyebrow mb-1.5 block px-1">{label}</span>
      {children}
    </label>
  );
}

export function SearchField({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <span className="relative block w-full max-w-sm">
      <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 size-[1.125rem] -translate-y-1/2 text-muted" />
      <input type="search" aria-label={label} {...props} className="field pl-10!" />
    </span>
  );
}

/** A drop-down filter. It lights up while it is narrowing the list. */
export function Filter({ label, value, options, onChange }: { label: string; value: string; options: readonly { id: string; label: string }[]; onChange: (v: string) => void }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={`field w-auto max-w-52 ${value ? "border-accent! bg-accent-soft! font-semibold" : ""}`}>
      {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
    </select>
  );
}

/** Search and filters in one row, with a single way back to everything. */
export function FilterBar({ active, onClear, children }: { active: boolean; onClear: () => void; children: ReactNode }) {
  return (
    <div role="search" className="mb-4 flex flex-wrap items-center gap-2">
      {children}
      {active && <button type="button" className="btn-quiet rise" onClick={onClear}><Icon name="close" className="size-3.5" />Clear filters</button>}
    </div>
  );
}

export function CopyButton({ text, label = "Copy", className = "btn-quiet", onError }: { text: () => string; label?: string; className?: string; onError: (e: unknown) => void }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <button type="button" className={className} onClick={() => navigator.clipboard.writeText(text()).then(() => setCopied(true), onError)}>
      <Icon name={copied ? "done" : "copy"} className="size-4" />{copied ? "Copied" : label}
    </button>
  );
}

export function Segmented<V extends string>({ label, options, value, onChange }: { label: string; options: { id: V; label: string }[]; value: V; onChange: (v: V) => void }) {
  const index = Math.max(0, options.findIndex((o) => o.id === value));
  return (
    <div role="group" aria-label={label} className="relative grid auto-cols-fr grid-flow-col rounded-[0.7rem] bg-sunken p-0.5">
      <span aria-hidden="true" className="slider inset-y-0.5 left-0.5 rounded-[0.6rem] bg-raised shadow-[0_1px_4px_rgb(0_0_0/0.16)]"
        style={{ width: `calc((100% - 4px) / ${options.length})`, translate: `${index * 100}% 0` }} />
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={o.id === value} onClick={() => onChange(o.id)}
          className={`relative min-h-10 whitespace-nowrap px-4 text-sm transition-colors md:min-h-8 ${o.id === value ? "font-semibold text-ink" : "font-medium text-muted"}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Empty({ icon, children }: { icon?: IconName; children: ReactNode }) {
  return (
    <div className="rise flex flex-col items-center gap-3 px-6 py-10 text-center text-[0.9375rem] text-muted">
      {icon && <span className="flex size-12 items-center justify-center rounded-full bg-accent-soft text-accent"><Icon name={icon} className="size-6" /></span>}
      <p>{children}</p>
    </div>
  );
}

export function Avatar({ name, large }: { name: string; large?: boolean }) {
  return (
    <span role="img" title={name} aria-label={name} className={`inline-flex shrink-0 items-center justify-center rounded-full bg-accent-soft font-semibold text-accent ${large ? "size-10 text-sm" : "size-7 text-[11px]"}`}>
      {name === "Unassigned" ? "–" : initials(name)}
    </span>
  );
}

const tone: Record<Priority, string> = {
  low: "bg-sunken text-muted",
  medium: "bg-sunken text-ink",
  high: "bg-signal-soft text-signal",
  urgent: "bg-danger-soft text-danger",
};
export function PriorityTag({ priority }: { priority: Priority }) {
  return <span className={`rounded-full px-2 py-0.5 text-xs font-semibold capitalize ${tone[priority]}`}>{priority}</span>;
}

/**
 * A sheet that rises from the bottom on phones and pops in at the centre on wider screens.
 * `children` receives `close`, which plays the exit animation before `onClose` runs.
 */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: (close: () => void) => ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const drag = useRef<{ y: number; at: number } | null>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  const [closing, setClosing] = useState(false);
  const close = useCallback(() => setClosing(true), []);
  // The exit animation is keyed off data-closing; close for real once it has finished.
  useEffect(() => {
    const dialog = ref.current;
    if (!closing || !dialog) return;
    void Promise.allSettled(dialog.getAnimations().map((a) => a.finished)).then(() => dialog.close());
  }, [closing]);

  // Phones: drag the header down to dismiss.
  function grab(e: PointerEvent<HTMLDivElement>) {
    if (window.matchMedia("(min-width: 48rem)").matches || (e.target as Element).closest("button")) return;
    drag.current = { y: e.clientY, at: e.timeStamp };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function pull(e: PointerEvent) {
    if (!drag.current || !ref.current) return;
    ref.current.style.transition = "none";
    ref.current.style.translate = `0 ${Math.max(0, e.clientY - drag.current.y)}px`;
  }
  function release(e: PointerEvent) {
    const start = drag.current;
    const dialog = ref.current;
    drag.current = null;
    if (!start || !dialog) return;
    const distance = e.clientY - start.y;
    const speed = distance / Math.max(1, e.timeStamp - start.at);
    if (e.type !== "pointercancel" && (distance > 120 || (distance > 32 && speed > 0.6))) return close();
    dialog.style.transition = "translate var(--t-move) var(--ease-glide)";
    dialog.style.translate = "0 0";
  }

  return (
    <dialog ref={ref} onClose={onClose} onCancel={(e) => { e.preventDefault(); close(); }} data-closing={closing ? "" : undefined} aria-label={title} className="sheet">
      <div onPointerDown={grab} onPointerMove={pull} onPointerUp={release} onPointerCancel={release} className="touch-none border-b border-line px-5 pb-3 pt-2 md:touch-auto md:pt-4">
        <span aria-hidden="true" className="mx-auto mb-2 block h-1.5 w-10 rounded-full bg-line md:hidden" />
        <div className="flex items-center justify-between gap-3">
          <h2 className="truncate text-xl font-bold tracking-[-0.015em]">{title}</h2>
          <button type="button" aria-label="Close" className="pressable flex size-9 shrink-0 items-center justify-center rounded-full bg-sunken text-muted" onClick={close}>
            <Icon name="close" className="size-4" />
          </button>
        </div>
      </div>
      <div className="min-h-0 overflow-y-auto overscroll-contain p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">{children(close)}</div>
    </dialog>
  );
}
