import { Stack, useLocalSearchParams } from 'expo-router';
import { useWorkspace } from '@cohivra/shared/react';
import { Mom } from '../../../components/Mom';
import { Empty, Screen, T } from '../../../components/ui';

export default function MeetingMinutes() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data } = useWorkspace();
  const meeting = data.meetings.find((item) => item.id === id);
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Meeting minutes' }} />
      {meeting ? <><T size="lead" bold>{meeting.title}</T><Mom key={meeting.id} meeting={meeting} /></>
        : <Empty icon="calendar-outline">This meeting no longer exists.</Empty>}
    </Screen>
  );
}
