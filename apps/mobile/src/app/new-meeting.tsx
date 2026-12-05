import { localDate, localZone } from '@cohivra/shared';
import { useWorkspace } from '@cohivra/shared/react';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Filter } from '../components/Filters';
import { Attendees } from '../components/People';
import { Button, Input, Screen, T } from '../components/ui';
import { toDate } from '../lib/dates';

export default function NewMeeting() {
  const { data, insert } = useWorkspace();
  const asked = useLocalSearchParams<{ project?: string }>();
  const [attendees, setAttendees] = useState([data.userId]);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(() => localDate());
  const [time, setTime] = useState('10:00');
  const [minutes, setMinutes] = useState('30');
  const [location, setLocation] = useState('');
  const [project, setProject] = useState(() => data.projects.find((p) => p.id === asked.project)?.id ?? '');
  const [agenda, setAgenda] = useState('');
  const [busy, setBusy] = useState(false);
  const when = toDate(date, time);
  const length = Number(minutes);

  async function schedule() {
    if (!when) return;
    setBusy(true);
    const created = await insert('meetings', { title: title.trim(), starts_at: when.toISOString(), duration_minutes: length, location, agenda, attendee_ids: attendees, project_id: project || null, time_zone: localZone(), organizer_id: data.userId });
    setBusy(false);
    // The new meeting takes the sheet's place, so going back returns to the list.
    if (created) router.replace({ pathname: '/meeting/[id]', params: { id: created.id } });
  }

  return (
    <Screen>
      <Input label="Title" value={title} onChangeText={setTitle} autoFocus />
      <Input label="Date (YYYY-MM-DD)" value={date} onChangeText={setDate} keyboardType="numbers-and-punctuation" />
      <Input label="Time (24-hour HH:MM)" value={time} onChangeText={setTime} keyboardType="numbers-and-punctuation" />
      <Input label="Length (minutes)" value={minutes} onChangeText={(text) => setMinutes(text.replace(/\D/g, ''))} keyboardType="number-pad" />
      <Input label="Location or link" value={location} onChangeText={setLocation} />
      {!!data.projects.length && <Filter label="Project" value={project} onChange={setProject} options={[{ id: '', label: 'No project' }, ...data.projects.map((p) => ({ id: p.id, label: p.name }))]} />}
      <Attendees value={attendees} onChange={setAttendees} />
      <Input label="Agenda" value={agenda} onChangeText={setAgenda} multiline />
      {!when && <T tone="danger" size="caption">Enter a valid date and time.</T>}
      <Button label="Create meeting" disabled={busy || !title.trim() || !when || length < 1} onPress={() => void schedule()} />
    </Screen>
  );
}
