"use client";
import { useState, type FormEvent } from "react";
import { formatDateTime, isoToZoned, localZone, MEETING_MODES, MEETING_STATUSES, meetingIcs, meetingWhen, memberName, REMINDERS, safeLink, uuid, zonedToIso, type AgendaTopic, type Meeting, type MeetingMode } from "@cohivra/shared";
import { useWorkspace } from "@cohivra/shared/react";
import { downloadBlob } from "@/lib/download";
import { Attendees } from "./Attendees";
import { Attachments } from "./Files";
import { Icon } from "./icons";
import { Field, Segmented, SectionTitle } from "./ui";

/** Everything arranged before a meeting: when, where, who and what. */
export function MeetingDetails({ meeting, onDelete }: { meeting: Meeting; onDelete: () => void }) {
  const { data, update, canEdit } = useWorkspace();
  const [edits, setEdits] = useState<Partial<Meeting>>({});
  const value = { ...meeting, ...edits };
  const set = (patch: Partial<Meeting>) => setEdits((e) => ({ ...e, ...patch }));
  const dirty = Object.keys(edits).length > 0;
  const zone = value.time_zone || localZone();
  const zones = [...new Set([zone, localZone(), "UTC", ...(typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [])])];
  const topics = value.topics ?? [];
  const setTopics = (next: AgendaTopic[]) => set({ topics: next });
  const topic = (id: string, patch: Partial<AgendaTopic>) => setTopics(topics.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const move = (index: number, by: number) => {
    const next = [...topics];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    setTopics(next);
  };
  const planned = topics.reduce((sum, t) => sum + (t.minutes || 0), 0);

  async function save(e?: FormEvent) {
    e?.preventDefault();
    if (!dirty) return true;
    const ok = await update("meetings", meeting.id, edits);
    if (ok) setEdits({});
    return ok;
  }
  async function calendar() {
    if (canEdit && !(await save())) return;
    const name = value.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || "meeting";
    downloadBlob(`${name}.ics`, new Blob([meetingIcs(data, value)], { type: "text/calendar;charset=utf-8" }));
  }
  const invite = () => {
    const emails = data.members.filter((m) => value.attendee_ids.includes(m.user_id) && m.user_id !== data.userId && m.email).map((m) => m.email);
    const lines = [
      `You are invited to: ${value.title}`, `When: ${meetingWhen(value)} (${value.duration_minutes} minutes)`,
      value.location && `Where: ${value.location}`, value.video_link && `Join: ${value.video_link}`, value.description,
      topics.length ? `Topics:\n${topics.map((t, i) => `${i + 1}. ${t.title}`).join("\n")}` : "",
    ].filter(Boolean).join("\n\n");
    const email = document.createElement("a");
    email.href = `mailto:${emails.map(encodeURIComponent).join(",")}?subject=${encodeURIComponent(`Invitation: ${value.title}`)}&body=${encodeURIComponent(lines)}`;
    email.click();
  };
  const link = safeLink(value.video_link ?? "");
  const people = [{ id: "", label: "Not set" }, ...data.members.map((m) => ({ id: m.user_id, label: m.full_name }))];

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap gap-2">
        {link.startsWith("http") && <a className="btn-primary" href={link} target="_blank" rel="noopener noreferrer"><Icon name="link" className="size-4" />Join video call</a>}
        <button type="button" className="btn-quiet" title="A calendar file for Google Calendar, Outlook or Apple Calendar, with your reminder" onClick={() => void calendar()}><Icon name="calendar" className="size-4" />Add to calendar</button>
        <button type="button" className="btn-quiet" title="Opens an email to the participants who have an email address" onClick={invite}><Icon name="mail" className="size-4" />Email invitation</button>
      </div>
      <form onSubmit={(e) => void save(e)} className="card p-4 sm:p-5">
        <fieldset disabled={!canEdit} className="space-y-5">
          <Field label="Title"><input className="field" required pattern=".*\S.*" value={value.title} onChange={(e) => set({ title: e.target.value })} /></Field>
          <Field label="Description"><textarea className="field min-h-20" value={value.description ?? ""} onChange={(e) => set({ description: e.target.value })} /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Starts"><input className="field" type="datetime-local" required value={isoToZoned(value.starts_at, zone)} onChange={(e) => { if (e.target.value) set({ starts_at: zonedToIso(e.target.value, zone), time_zone: zone }); }} /></Field>
            <Field label="Length (minutes)"><input className="field" type="number" min={1} required value={value.duration_minutes} onChange={(e) => set({ duration_minutes: Number(e.target.value) })} /></Field>
            {/* Changing the zone keeps the same clock time in the new place. */}
            <Field label="Time zone"><select className="field" value={zone} onChange={(e) => set({ time_zone: e.target.value, starts_at: zonedToIso(isoToZoned(value.starts_at, zone), e.target.value) })}>{zones.map((z) => <option key={z}>{z}</option>)}</select></Field>
            <Field label="Reminder"><select className="field" value={String(value.reminder_minutes ?? 0)} onChange={(e) => set({ reminder_minutes: Number(e.target.value) })}>{REMINDERS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select></Field>
          </div>
          <div>
            <span className="eyebrow mb-1.5 block px-1">Kind of meeting</span>
            <Segmented<MeetingMode> label="Kind of meeting" value={value.mode ?? "online"} onChange={(mode) => set({ mode })} options={MEETING_MODES} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Location"><input className="field" value={value.location} onChange={(e) => set({ location: e.target.value })} /></Field>
            <Field label="Video call link"><input className="field" type="url" placeholder="Paste a Meet, Teams or Zoom link" value={value.video_link ?? ""} onChange={(e) => set({ video_link: e.target.value })} /></Field>
            <Field label="Organizer"><select className="field" value={value.organizer_id ?? ""} onChange={(e) => set({ organizer_id: e.target.value || null })}>{people.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></Field>
            <Field label="Project"><select className="field" value={value.project_id ?? ""} onChange={(e) => set({ project_id: e.target.value || null })}><option value="">None</option>{data.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
          </div>
          <Attendees value={value.attendee_ids} disabled={!canEdit} onChange={(attendee_ids) => set({ attendee_ids, absent_ids: (value.absent_ids ?? []).filter((x) => !attendee_ids.includes(x)) })} />
          {data.members.some((m) => !value.attendee_ids.includes(m.user_id)) && (
            <fieldset>
              <legend className="eyebrow mb-1.5 px-1">Absent</legend>
              <div className="flex flex-wrap gap-2">
                {data.members.filter((m) => !value.attendee_ids.includes(m.user_id)).map((m) => (
                  <label key={m.user_id} className="pressable flex min-h-11 cursor-pointer items-center gap-2.5 rounded-full bg-sunken py-1.5 pl-2 pr-4 text-[0.9375rem] font-medium has-checked:bg-signal-soft">
                    <input type="checkbox" className="check" checked={!!value.absent_ids?.includes(m.user_id)} onChange={(e) => set({ absent_ids: e.target.checked ? [...(value.absent_ids ?? []), m.user_id] : (value.absent_ids ?? []).filter((x) => x !== m.user_id) })} />
                    {m.full_name}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <fieldset className="space-y-2">
            <legend className="eyebrow mb-1.5 px-1">Topics{planned > 0 && ` · ${planned} of ${value.duration_minutes} minutes planned`}</legend>
            {topics.map((t, i) => (
              <div key={t.id} className="flex flex-wrap items-center gap-2 rounded-2xl bg-sunken/60 p-2">
                <input className="field min-w-0 flex-1 basis-48" aria-label={`Topic ${i + 1}`} placeholder="Topic" value={t.title} onChange={(e) => topic(t.id, { title: e.target.value })} />
                <select className="field w-auto max-w-44" aria-label="Led by" value={t.leader_id ?? ""} onChange={(e) => topic(t.id, { leader_id: e.target.value || null })}><option value="">No leader</option>{data.members.map((m) => <option key={m.user_id} value={m.user_id}>{m.full_name}</option>)}</select>
                <input className="field w-24" type="number" min={0} aria-label="Minutes" placeholder="Min" value={t.minutes || ""} onChange={(e) => topic(t.id, { minutes: Number(e.target.value) })} />
                <span className="ml-auto flex">
                  <button type="button" className="btn-quiet px-3!" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><Icon name="up" className="size-4" /></button>
                  <button type="button" className="btn-quiet px-3!" aria-label="Move down" disabled={i === topics.length - 1} onClick={() => move(i, 1)}><Icon name="down" className="size-4" /></button>
                  <button type="button" className="btn-danger px-3!" aria-label="Remove topic" onClick={() => setTopics(topics.filter((x) => x.id !== t.id))}><Icon name="close" className="size-4" /></button>
                </span>
              </div>
            ))}
            <button type="button" className="btn-quiet" onClick={() => setTopics([...topics, { id: uuid(), title: "", leader_id: null, minutes: 0 }])}><Icon name="plus" className="size-4" />Add topic</button>
          </fieldset>
          {canEdit && (
            <>
              <div>
                <span className="eyebrow mb-1.5 block px-1">Status</span>
                <Segmented label="Status" value={value.status} onChange={(status) => set({ status })} options={[...MEETING_STATUSES]} />
              </div>
              <div className="flex justify-between gap-2">
                <button type="button" className="btn-danger" onClick={onDelete}><Icon name="trash" className="size-4" />Delete</button>
                <button className="btn-primary" disabled={!dirty}>{dirty ? "Save details" : "Saved"}</button>
              </div>
            </>
          )}
        </fieldset>
      </form>
      <Attachments home={{ project_id: meeting.project_id, meeting_id: meeting.id }} />
      {meeting.approved_at && (
        <section>
          <SectionTitle>Approval</SectionTitle>
          <p className="card px-4 py-3 text-[0.9375rem]">Minutes approved by {memberName(data, meeting.approved_by ?? null)} on {formatDateTime(meeting.approved_at)}.</p>
        </section>
      )}
    </div>
  );
}
