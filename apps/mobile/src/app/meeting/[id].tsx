import { meetingWhen, space, type Meeting } from '@cohivra/shared';
import { useWorkspace } from '@cohivra/shared/react';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { Alert, View } from 'react-native';
import { MeetingDetails } from '../../components/MeetingDetails';
import { Agenda, Notes } from '../../components/MeetingNotes';
import { Button, Empty, Screen, Segmented, T } from '../../components/ui';

const TABS = [{ id: 'details', label: 'Details' }, { id: 'agenda', label: 'Agenda' }, { id: 'notes', label: 'Notes' }] as const;
type Tab = (typeof TABS)[number]['id'];

export default function MeetingScreen() {
  const { id, tab } = useLocalSearchParams<{ id: string; tab?: string }>();
  const { data } = useWorkspace();
  const meeting = data.meetings.find((m) => m.id === id);
  if (meeting && (tab === 'mom' || tab === 'recordings')) return <Redirect href={{ pathname: '/document/minutes/[id]', params: { id } }} />;
  return meeting ? <Detail key={meeting.id} meeting={meeting} tab={TABS.find((t) => t.id === tab)?.id ?? 'details'} /> : <Screen><Empty icon="calendar-outline">This meeting no longer exists.</Empty></Screen>;
}

function Detail({ meeting, tab }: { meeting: Meeting; tab: Tab }) {
  const { data, remove, canEdit } = useWorkspace();
  const show = (next: Tab) => router.setParams({ tab: next });
  // Sections stay mounted so switching preserves typing.
  const section = (id: Tab) => ({ display: tab === id ? 'flex' as const : 'none' as const, gap: space.md });

  async function destroy() {
    for (const r of data.recordings.filter((x) => x.meeting_id === meeting.id)) if (!(await remove('recordings', r.id))) return;
    if (await remove('meetings', meeting.id)) router.back();
  }
  const confirmDelete = () => Alert.alert('Delete this meeting?', 'Its recordings, agenda, notes and minutes are deleted too. Its tasks and attached files are kept.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: () => void destroy() },
  ]);

  return (
    <Screen>
      <T size="display" style={{ fontWeight: '700', letterSpacing: -0.6 }}>{meeting.title}</T>
      <T tone="muted">{meetingWhen(meeting)} · {meeting.duration_minutes} min{meeting.location ? ` · ${meeting.location}` : ''}</T>
      <Button label="Meeting minutes" kind="quiet" onPress={() => router.push({ pathname: '/document/minutes/[id]', params: { id: meeting.id } })} />
      <Segmented label="Section" value={tab} onChange={show} options={[...TABS]} />
      <View style={section('details')}>
        <MeetingDetails meeting={meeting} />
        {canEdit && <Button label="Delete meeting" kind="danger" onPress={confirmDelete} />}
      </View>
      <View style={section('agenda')}><Agenda meeting={meeting} /></View>
      <View style={section('notes')}><Notes meeting={meeting} /></View>
    </Screen>
  );
}
