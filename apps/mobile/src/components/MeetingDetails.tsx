import { formatDateTime, localDate, localZone, MEETING_MODES, MEETING_STATUSES, meetingIcs, meetingWhen, memberName, REMINDERS, safeFileName, safeLink, space, uuid, type AgendaTopic, type Meeting } from '@cohivra/shared';
import { useWorkspace } from '@cohivra/shared/react';
import { useState } from 'react';
import { Linking, View } from 'react-native';
import { toDate } from '../lib/dates';
import { shareFile } from '../lib/documents';
import { Attachments } from './Attachments';
import { Filter, FilterBar } from './Filters';
import { Attendees } from './People';
import { Button, Card, CheckRow, Group, Heading, IconButton, Input, Segmented, T } from './ui';

const clock = (iso: string) => ({ date: localDate(new Date(iso)), time: new Date(iso).toTimeString().slice(0, 5) });

/** Everything arranged before a meeting: when, where, who and what. */
export function MeetingDetails({ meeting }: { meeting: Meeting }) {
  const { data, update, fail, canEdit } = useWorkspace();
  const [edits, setEdits] = useState<Partial<Meeting>>({});
  const [typed, setTyped] = useState<{ date: string; time: string } | null>(null);
  const value = { ...meeting, ...edits };
  const set = (patch: Partial<Meeting>) => { if (canEdit) setEdits((e) => ({ ...e, ...patch })); };
  const when = typed ?? clock(value.starts_at);
  const badWhen = !toDate(when.date, when.time);
  const badLength = !(value.duration_minutes >= 1);
  const dirty = Object.keys(edits).length > 0 || !!typed;
  const topics = value.topics ?? [];
  const setTopics = (next: AgendaTopic[]) => set({ topics: next });
  const topic = (id: string, patch: Partial<AgendaTopic>) => setTopics(topics.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const move = (index: number, by: number) => {
    const next = [...topics];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    setTopics(next);
  };
  const people = [{ id: '', label: 'Not set' }, ...data.members.map((m) => ({ id: m.user_id, label: m.full_name }))];
  const link = safeLink(value.video_link ?? '');
  const others = data.members.filter((m) => !value.attendee_ids.includes(m.user_id));

  function setWhen(patch: Partial<{ date: string; time: string }>) {
    const next = { ...when, ...patch };
    const moment = toDate(next.date, next.time);
    setTyped(next);
    // A phone keeps the time in its own time zone.
    if (moment) set({ starts_at: moment.toISOString(), time_zone: localZone() });
  }
  async function save() {
    if (!dirty) return true;
    if (badWhen || badLength || !value.title.trim()) { fail(new Error('Check the title, date, time and length first.')); return false; }
    const ok = await update('meetings', meeting.id, edits);
    if (ok) { setEdits({}); setTyped(null); }
    return ok;
  }
  async function calendar() {
    if (canEdit && !(await save())) return;
    await shareFile(`${safeFileName(value.title) || 'meeting'}.ics`, 'text/calendar', meetingIcs(data, value)).catch(fail);
  }
  async function invite() {
    const emails = data.members.filter((m) => value.attendee_ids.includes(m.user_id) && m.user_id !== data.userId && m.email).map((m) => m.email);
    const lines = [
      `You are invited to: ${value.title}`, `When: ${meetingWhen(value)} (${value.duration_minutes} minutes)`,
      value.location && `Where: ${value.location}`, value.video_link && `Join: ${value.video_link}`, value.description,
      topics.length ? `Topics:\n${topics.map((t, i) => `${i + 1}. ${t.title}`).join('\n')}` : '',
    ].filter(Boolean).join('\n\n');
    await Linking.openURL(`mailto:${emails.map(encodeURIComponent).join(',')}?subject=${encodeURIComponent(`Invitation: ${value.title}`)}&body=${encodeURIComponent(lines)}`)
      .catch(() => fail(new Error('No email app is set up on this phone.')));
  }

  return (
    <>
      {link.startsWith('http') && <Button label="Join video call" onPress={() => void Linking.openURL(link).catch(fail)} />}
      <Input label="Title" value={value.title} editable={canEdit} onChangeText={(title) => set({ title })} />
      <Input label="Description" multiline value={value.description ?? ''} editable={canEdit} onChangeText={(description) => set({ description })} />
      <Input label="Date (YYYY-MM-DD)" value={when.date} editable={canEdit} keyboardType="numbers-and-punctuation" onChangeText={(date) => setWhen({ date })} />
      <Input label="Time (24-hour HH:MM)" value={when.time} editable={canEdit} keyboardType="numbers-and-punctuation" onChangeText={(time) => setWhen({ time })} />
      {badWhen && <T tone="danger" size="caption">Enter a valid date and time.</T>}
      {!!meeting.time_zone && meeting.time_zone !== localZone() && !typed && <T tone="muted" size="caption">Planned as {meetingWhen(meeting)}. The fields above use this phone’s time.</T>}
      <Input label="Length (minutes)" value={value.duration_minutes ? String(value.duration_minutes) : ''} editable={canEdit} keyboardType="number-pad" onChangeText={(text) => set({ duration_minutes: Number(text.replace(/\D/g, '')) })} />
      <Segmented label="Kind of meeting" value={value.mode ?? 'online'} onChange={(mode) => set({ mode })} options={MEETING_MODES} />
      <Input label="Location" value={value.location} editable={canEdit} onChangeText={(location) => set({ location })} />
      <Input label="Video call link" value={value.video_link ?? ''} editable={canEdit} placeholder="Paste a Meet, Teams or Zoom link" autoCapitalize="none" autoCorrect={false} keyboardType="url" onChangeText={(video_link) => set({ video_link })} />
      {canEdit && (
        <FilterBar active={false} onClear={() => {}}>
          <Filter plain label="Reminder" value={String(value.reminder_minutes ?? 0)} onChange={(r) => set({ reminder_minutes: Number(r) })} options={REMINDERS} />
          <Filter plain label="Organizer" value={value.organizer_id ?? ''} onChange={(id) => set({ organizer_id: id || null })} options={people.map((p) => (p.id ? { id: p.id, label: `Organizer: ${p.label}` } : { id: '', label: 'No organizer' }))} />
          {!!data.projects.length && <Filter plain label="Project" value={value.project_id ?? ''} onChange={(id) => set({ project_id: id || null })} options={[{ id: '', label: 'No project' }, ...data.projects.map((p) => ({ id: p.id, label: p.name }))]} />}
        </FilterBar>
      )}
      <Attendees value={value.attendee_ids} disabled={!canEdit} onChange={(attendee_ids) => set({ attendee_ids, absent_ids: (value.absent_ids ?? []).filter((x) => !attendee_ids.includes(x)) })} />
      {!!others.length && (
        <>
          <Heading>Absent</Heading>
          <Group>
            {others.map((m) => <CheckRow key={m.user_id} title={m.full_name} checked={!!value.absent_ids?.includes(m.user_id)}
              onChange={(on) => set({ absent_ids: on ? [...(value.absent_ids ?? []), m.user_id] : (value.absent_ids ?? []).filter((x) => x !== m.user_id) })} />)}
          </Group>
        </>
      )}
      <Heading>Topics</Heading>
      {topics.map((t, i) => (
        <Card key={t.id}>
          <Input label={`Topic ${i + 1}`} value={t.title} editable={canEdit} onChangeText={(title) => topic(t.id, { title })} />
          <Input label="Minutes" value={t.minutes ? String(t.minutes) : ''} editable={canEdit} keyboardType="number-pad" onChangeText={(text) => topic(t.id, { minutes: Number(text.replace(/\D/g, '')) })} />
          {canEdit && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
              <View style={{ flex: 1 }}><Filter plain label="Led by" value={t.leader_id ?? ''} onChange={(id) => topic(t.id, { leader_id: id || null })} options={people.map((p) => (p.id ? p : { id: '', label: 'No leader' }))} /></View>
              <IconButton icon="arrow-up" label="Move up" disabled={i === 0} onPress={() => move(i, -1)} />
              <IconButton icon="arrow-down" label="Move down" disabled={i === topics.length - 1} onPress={() => move(i, 1)} />
              <IconButton icon="trash-outline" tone="danger" label="Remove topic" onPress={() => setTopics(topics.filter((x) => x.id !== t.id))} />
            </View>
          )}
        </Card>
      ))}
      {canEdit && <Button label="Add topic" kind="quiet" onPress={() => setTopics([...topics, { id: uuid(), title: '', leader_id: null, minutes: 0 }])} />}
      {canEdit && <Segmented label="Status" value={value.status} onChange={(status) => set({ status })} options={[...MEETING_STATUSES]} />}
      {canEdit && <Button label={dirty ? 'Save details' : 'Saved'} disabled={!dirty} onPress={() => void save()} />}
      <Button label="Add to calendar" kind="quiet" onPress={() => void calendar()} />
      <Button label="Email invitation" kind="quiet" onPress={() => void invite()} />
      <Attachments home={{ project_id: meeting.project_id, meeting_id: meeting.id }} />
      {meeting.approved_at && <T tone="muted">Minutes approved by {memberName(data, meeting.approved_by ?? null)} on {formatDateTime(meeting.approved_at)}.</T>}
    </>
  );
}
