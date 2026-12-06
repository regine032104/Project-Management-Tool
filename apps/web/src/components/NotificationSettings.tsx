"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { DEFAULT_PREFS, deviceZone, NOTIFICATION_KINDS, setWorkspaceZone, type NotificationKind, type NotificationPrefs } from "@cohivra/shared";
import { useWorkspace } from "@cohivra/shared/react";
import { supabase } from "@/lib/supabase";
import { Field, SectionTitle } from "./ui";

const DUE_CHOICES = [72, 48, 24, 6, 1];
const MEETING_CHOICES: [number, string][] = [[1440, "1 day before"], [60, "1 hour before"], [15, "15 minutes before"], [5, "5 minutes before"], [0, "When it starts"]];
const GROUPS = ["Tasks", "Reminders", "Meetings", "People"] as const;

const toggle = (list: number[], value: number) => (list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);

/** How and when this person is reminded. Saved per person, so every device they use follows it. */
export function NotificationSettings() {
  const { store } = useWorkspace();
  const [prefs, setPrefs] = useState<NotificationPrefs | null>(null);
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState("");
  useEffect(() => { void store.notifications.getPrefs().then(setPrefs, (e: Error) => { setError(e.message); setPrefs(DEFAULT_PREFS); }); }, [store]);

  if (!prefs) return <section id="notifications"><SectionTitle>Notifications</SectionTitle><p role="status" className="text-sm text-muted">Loading…</p></section>;
  const change = (patch: Partial<NotificationPrefs>) => { setPrefs({ ...prefs, ...patch }); setState("idle"); };
  const muted = new Set<NotificationKind>(prefs.muted_kinds as NotificationKind[]);
  async function save() {
    setState("saving"); setError("");
    try {
      await store.notifications.savePrefs({ ...prefs!, due_soon_hours: [...prefs!.due_soon_hours].sort((a, b) => b - a), meeting_minutes: [...prefs!.meeting_minutes].sort((a, b) => b - a) });
      setState("saved");
    } catch (e) { setError(e instanceof Error ? e.message : "That could not be saved."); setState("idle"); }
  }
  return (
    <section id="notifications">
      <SectionTitle>Notifications</SectionTitle>
      <div className="space-y-5">
        <p className="text-sm text-muted">{store.mode === "cloud" ? "Reminders are made by the server, so they arrive even when Cohivra is closed. They appear in the bell and the Alerts tab on every device you log in on." : "Reminders are worked out while Cohivra is open on this device, and caught up the next time you open it. Log in to get them while it is closed."}</p>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-[0.9375rem] font-semibold">Warn me before a task is due</legend>
          <div className="flex flex-wrap gap-2">
            {DUE_CHOICES.map((h) => <Chip key={h} on={prefs.due_soon_hours.includes(h)} onChange={() => change({ due_soon_hours: toggle(prefs.due_soon_hours, h) })}>{h === 1 ? "1 hour" : h >= 24 && h % 24 === 0 ? `${h / 24} ${h === 24 ? "day" : "days"}` : `${h} hours`}</Chip>)}
          </div>
          <p className="text-[0.8125rem] text-muted">A task due on a date is due at the end of that day.</p>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Tell me if a To do task is not started">
            <select className="field" value={prefs.unstarted_hours} onChange={(e) => change({ unstarted_hours: Number(e.target.value) })}>
              <option value={0}>Never</option><option value={24}>1 day before it is due</option><option value={48}>2 days before it is due</option><option value={72}>3 days before it is due</option>
            </select>
          </Field>
          <Field label="When a task is overdue">
            <select className="field" value={prefs.overdue_repeat_hours} onChange={(e) => change({ overdue_repeat_hours: Number(e.target.value) })}>
              <option value={0}>Tell me once</option><option value={6}>Repeat every 6 hours</option><option value={12}>Repeat every 12 hours</option><option value={24}>Repeat every day</option>
            </select>
          </Field>
        </div>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-[0.9375rem] font-semibold">Remind me about meetings</legend>
          <div className="flex flex-wrap gap-2">
            {MEETING_CHOICES.map(([m, label]) => <Chip key={m} on={prefs.meeting_minutes.includes(m)} onChange={() => change({ meeting_minutes: toggle(prefs.meeting_minutes, m) })}>{label}</Chip>)}
          </div>
        </fieldset>
        <fieldset className="space-y-3">
          <legend className="mb-1 text-[0.9375rem] font-semibold">Kinds of notification</legend>
          {GROUPS.map((group) => (
            <div key={group}>
              <p className="mb-1 text-[0.75rem] font-semibold uppercase tracking-wide text-muted">{group}</p>
              <div className="flex flex-wrap gap-2">
                {(Object.keys(NOTIFICATION_KINDS) as NotificationKind[]).filter((k) => NOTIFICATION_KINDS[k].group === group).map((k) => (
                  <Chip key={k} on={!muted.has(k)} onChange={() => change({ muted_kinds: muted.has(k) ? prefs.muted_kinds.filter((x) => x !== k) : [...prefs.muted_kinds, k] })}>{NOTIFICATION_KINDS[k].label}</Chip>
                ))}
              </div>
            </div>
          ))}
        </fieldset>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn-primary" disabled={state === "saving"} onClick={() => void save()}>{state === "saving" ? "Saving…" : "Save notification settings"}</button>
          {state === "saved" && <span role="status" className="text-sm text-signal">Saved. It applies on all your devices.</span>}
          {error && <span role="alert" className="text-sm text-danger">{error}</span>}
        </div>
        <p className="text-[0.8125rem] text-muted">Delivery: in the app only. Email and phone push messages are not part of Cohivra yet.</p>
      </div>
    </section>
  );
}

function Chip({ on, onChange, children }: { on: boolean; onChange: () => void; children: ReactNode }) {
  return (
    <label className={`pressable inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full px-4 text-[0.875rem] transition-colors has-focus-visible:outline-2 ${on ? "bg-accent-soft font-semibold text-accent" : "bg-sunken text-muted"}`}>
      <input type="checkbox" className="sr-only" checked={on} onChange={onChange} />{children}
    </label>
  );
}

/** Deadlines and reminders follow one time zone for everyone in the workspace. */
export function WorkspaceZone() {
  const { data, store, refresh, canEdit, fail } = useWorkspace();
  const mine = data.members.find((m) => m.user_id === data.userId)?.role;
  const zones = useMemo(() => {
    const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
    return ["UTC", ...all.filter((z) => z !== "UTC")];
  }, []);
  const zone = data.workspace.time_zone ?? "UTC";
  const [value, setValue] = useState(zone);
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  if (store.mode !== "cloud") {
    return <section><SectionTitle>Time zone</SectionTitle><p className="text-sm text-muted">Deadlines use this device&rsquo;s time zone ({deviceZone()}). A task due on a date is due at the end of that day.</p></section>;
  }
  const manager = mine === "owner" || mine === "admin";
  async function save() {
    setState("saving");
    try { await setWorkspaceZone(supabase!, data.workspace.id, value); await refresh(); setState("saved"); } catch (e) { fail(e); setState("idle"); }
  }
  return (
    <section>
      <SectionTitle>Time zone</SectionTitle>
      <div className="space-y-3">
        <p className="text-sm text-muted">Deadlines and reminders for everyone in this workspace are read in one time zone. A task due on a date is due at the end of that day.</p>
        <Field label="Workspace time zone">
          <select className="field" value={value} disabled={!manager || !canEdit} onChange={(e) => { setValue(e.target.value); setState("idle"); }}>
            {(zones.includes(value) ? zones : [value, ...zones]).map((z) => <option key={z} value={z}>{z}</option>)}
          </select>
        </Field>
        {manager ? (
          <div className="flex items-center gap-3">
            <button type="button" className="btn-primary" disabled={state === "saving" || value === zone} onClick={() => void save()}>Save time zone</button>
            {state === "saved" && <span role="status" className="text-sm text-signal">Saved.</span>}
          </div>
        ) : <p className="text-[0.8125rem] text-muted">Only an owner or admin can change it.</p>}
      </div>
    </section>
  );
}
