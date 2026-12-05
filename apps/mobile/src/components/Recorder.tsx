import { CONSENT_NOTICE, formatBytes, formatDateTime, formatDuration, radius, recordingFileName, space, type Recording } from '@cohivra/shared';
import { useWorkspace } from '@cohivra/shared/react';
import { createAudioPlayer, RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import * as DocumentPicker from 'expo-document-picker';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, BackHandler, Linking, Pressable, StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { addFile, sendFile } from '../lib/files';
import { Button, Card, CheckRow, Empty, Group, Heading, IconButton, impactHaptic, Row, T, useColors } from './ui';

/** One voice channel keeps long meetings small: about 29 MB an hour. */
const QUALITY = { ...RecordingPresets.HIGH_QUALITY, numberOfChannels: 1, bitRate: 64000 };
const AWAKE = 'cohivra-recording';
const ignore = () => {};

/** How long an audio file plays, in seconds. Gives up and says 0 if the phone cannot tell. */
async function lengthOf(uri: string): Promise<number> {
  const player = createAudioPlayer(uri);
  try {
    for (let tries = 0; tries < 30 && !(player.duration > 0); tries += 1) await new Promise((r) => setTimeout(r, 100));
    return player.duration > 0 ? Math.round(player.duration) : 0;
  } finally {
    player.remove();
  }
}

export function Recorder({ meetingId, onActiveChange, readOnly }: { meetingId: string; onActiveChange?: (active: boolean) => void; readOnly?: boolean }) {
  const { data, store, insert, fail, canEdit } = useWorkspace();
  const recorder = useAudioRecorder(QUALITY);
  const status = useAudioRecorderState(recorder, 500);
  const [recording, setRecording] = useState(false);
  const [paused, setPaused] = useState(false);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [unsaved, setUnsaved] = useState<{ uri: string; seconds: number } | null>(null);
  const items = data.recordings.filter((r) => r.meeting_id === meetingId);

  useEffect(() => { onActiveChange?.(recording); }, [recording, onActiveChange]);
  // A sleeping screen can end a long meeting's recording.
  useEffect(() => {
    if (!recording) return;
    void activateKeepAwakeAsync(AWAKE).catch(ignore);
    return () => { void deactivateKeepAwake(AWAKE).catch(ignore); };
  }, [recording]);

  // Leaving the screen would discard the audio, so back navigation is held while recording or saving.
  const locked = recording || busy;
  // Only while this screen is in front, so notes opened on top of it can still be closed.
  useFocusEffect(useCallback(() => {
    if (!locked) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, [locked]));

  async function start() {
    setBusy(true);
    try {
      const permission = await requestRecordingPermissionsAsync();
      setBlocked(!permission.granted);
      if (permission.granted) {
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        recorder.record();
        setPaused(false);
        setRecording(true);
      }
    } catch (e) { fail(e); }
    setBusy(false);
  }

  async function save(uri: string, seconds: number) {
    setBusy(true);
    try {
      const { path, size } = await addFile(store, 'recordings', 'meeting.m4a', uri, 'audio/mp4');
      const row = await insert('recordings', { meeting_id: meetingId, path, mime: 'audio/mp4', duration_seconds: seconds, size_bytes: size, created_by: data.userId });
      setUnsaved(row ? null : { uri, seconds });
    } catch (e) {
      setUnsaved({ uri, seconds });
      fail(e);
    }
    setBusy(false);
  }

  function togglePause() {
    try {
      if (paused) recorder.record();
      else recorder.pause();
      setPaused(!paused);
    } catch (e) { fail(e); }
  }

  async function uploadAudio() {
    setBusy(true);
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: 'audio/*', copyToCacheDirectory: true, multiple: true });
      for (const file of result.canceled ? [] : result.assets) {
        const mime = file.mimeType ?? 'audio/mp4';
        const seconds = await lengthOf(file.uri);
        const { path, size } = await addFile(store, 'recordings', file.name, file.uri, mime);
        if (!(await insert('recordings', { meeting_id: meetingId, path, mime, duration_seconds: seconds, size_bytes: size, created_by: data.userId }))) break;
      }
    } catch (e) { fail(e); }
    setBusy(false);
  }

  async function stop() {
    setBusy(true);
    try {
      const seconds = Math.round(status.durationMillis / 1000);
      await recorder.stop();
      setRecording(false);
      await setAudioModeAsync({ allowsRecording: false });
      if (!recorder.uri) throw new Error('The recording could not be saved.');
      await save(recorder.uri, seconds);
    } catch (e) { fail(e); setRecording(false); setBusy(false); }
  }

  return (
    <>
      <Stack.Screen options={{ gestureEnabled: !locked, headerBackVisible: !locked }} />
      <Heading>Recordings</Heading>
      {canEdit && (!readOnly || recording) && (
        <Card>
          <View style={styles.control}>
            <RecordButton recording={recording} paused={paused} disabled={busy || (!recording && !consent)} onPress={() => void (recording ? stop() : start())} />
            <T bold style={{ fontVariant: ['tabular-nums'] }}>
              {busy ? 'Please wait…' : recording ? `${paused ? 'Paused' : 'Stop and save'} · ${formatDuration(status.durationMillis / 1000)}` : 'Start recording'}
            </T>
            <T tone="muted" size="caption" style={{ textAlign: 'center' }}>
              {recording ? 'Keep Cohivra open until you stop. You can write notes while it records.' : consent ? 'No time limit. Allow the microphone when your phone asks.' : 'Tick the box below to turn recording on.'}
            </T>
          </View>
          {recording ? <Button label={paused ? 'Resume recording' : 'Pause recording'} kind="quiet" disabled={busy} onPress={togglePause} />
            : (
              <>
                <CheckRow title="Everyone agrees to be recorded" subtitle={CONSENT_NOTICE} checked={consent} onChange={setConsent} />
                <Button label="Upload an audio file" kind="quiet" disabled={busy} onPress={() => void uploadAudio()} />
              </>
            )}
          {blocked && !recording && (
            <>
              <T tone="danger">The microphone is blocked. In your phone settings, allow the microphone for Cohivra (or Expo Go), then try again.</T>
              <Button label="Open phone settings" kind="quiet" onPress={() => void Linking.openSettings().catch(fail)} />
            </>
          )}
          {unsaved && !busy && !recording && <Button label="Retry saving last recording" kind="quiet" onPress={() => void save(unsaved.uri, unsaved.seconds)} />}
        </Card>
      )}
      <Group>
        {items.map((r) => <RecordingRow key={r.id} recording={r} title={formatDateTime(r.created_at)} subtitle={`${formatDuration(r.duration_seconds)} · ${formatBytes(r.size_bytes)}`} disabled={recording} deletable={!readOnly} />)}
      </Group>
      {!items.length && <Empty icon="mic-outline">No recordings yet.</Empty>}
    </>
  );
}

/** One saved recording: play or pause it, save or send it, and (optionally) delete it. */
export function RecordingRow({ recording, title, subtitle, disabled, deletable, onPress }: { recording: Recording; title: string; subtitle: string; disabled?: boolean; deletable?: boolean; onPress?: () => void }) {
  const { data, store, remove, fail, canEdit } = useWorkspace();
  const player = useAudioPlayer(null);
  const status = useAudioPlayerStatus(player);
  const [loaded, setLoaded] = useState(false);
  const meeting = data.meetings.find((m) => m.id === recording.meeting_id);

  useEffect(() => { if (disabled && loaded) player.pause(); }, [disabled, loaded, player]);

  async function play() {
    try {
      if (status.playing) return player.pause();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      if (!loaded) {
        const url = await store.fileUrl('recordings', recording.path);
        if (!url) throw new Error('This recording is missing on this phone.');
        player.replace(url);
        setLoaded(true);
      } else if (status.didJustFinish || (status.duration > 0 && status.currentTime >= status.duration - 0.25)) {
        await player.seekTo(0);
      }
      player.play();
    } catch (e) { fail(e); }
  }
  const send = () => void sendFile(store, 'recordings', recording.path, recordingFileName(meeting?.title ?? 'meeting', recording.created_at, recording.mime), recording.mime).catch(fail);
  const confirmDelete = () => Alert.alert('Delete this recording?', 'This cannot be undone.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: () => void remove('recordings', recording.id) },
  ]);

  return (
    <Row title={title} subtitle={loaded ? `${formatDuration(status.currentTime)} of ${formatDuration(recording.duration_seconds)}` : subtitle} onPress={onPress}
      trailing={(
        <View style={styles.actions}>
          <IconButton icon={status.playing ? 'pause-circle' : 'play-circle'} label={status.playing ? 'Pause' : 'Play'} disabled={disabled} onPress={() => void play()} />
          <IconButton icon="download-outline" label="Save or send the recording" disabled={disabled} onPress={send} />
          {deletable && canEdit && <IconButton icon="trash-outline" tone="danger" label="Delete recording" disabled={disabled} onPress={confirmDelete} />}
        </View>
      )} />
  );
}

/** Voice Memos style control: the red disc folds into a stop square and breathes while recording. */
function RecordButton({ recording, paused, disabled, onPress }: { recording: boolean; paused: boolean; disabled: boolean; onPress: () => void }) {
  const c = useColors();
  const size = useSharedValue(56);
  const corner = useSharedValue(28);
  const pulse = useSharedValue(1);
  useEffect(() => {
    size.set(withTiming(recording ? 28 : 56, { duration: 240 }));
    corner.set(withTiming(recording ? 7 : 28, { duration: 240 }));
    if (recording && !paused) pulse.set(withRepeat(withTiming(0.55, { duration: 700 }), -1, true));
    else {
      cancelAnimation(pulse);
      pulse.set(withTiming(1));
    }
  }, [recording, paused, size, corner, pulse]);
  const shape = useAnimatedStyle(() => ({ width: size.value, height: size.value, borderRadius: corner.value, opacity: pulse.value }));
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={recording ? 'Stop and save recording' : 'Start recording'} accessibilityState={{ disabled }} disabled={disabled}
      onPress={() => { impactHaptic(); onPress(); }}
      style={({ pressed }) => [styles.ring, { borderColor: c.line, opacity: disabled ? 0.4 : pressed ? 0.7 : 1 }]}>
      <Animated.View style={[{ backgroundColor: c.danger }, shape]} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  control: { alignItems: 'center', gap: space.sm, paddingVertical: space.md },
  ring: { width: 72, height: 72, borderRadius: radius.pill, borderWidth: 4, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', alignItems: 'center', paddingRight: space.sm },
});
