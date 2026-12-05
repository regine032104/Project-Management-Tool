"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CONSENT_NOTICE, formatBytes, formatDateTime, formatDuration, recordingFileName, type Recording } from "@cohivra/shared";
import { useWorkspace } from "@cohivra/shared/react";
import { downloadStored } from "@/lib/download";
import { liveSpeech, prepareLiveSpeech } from "@/lib/liveSpeech";
import { Icon } from "./icons";
import { SectionTitle } from "./ui";

/** Browser errors, turned into what to do about them. */
function microphoneProblem(error: unknown) {
  if (!navigator.mediaDevices?.getUserMedia) return "This page cannot use the microphone. Open Cohivra at http://localhost:3000 (or an https address) in Chrome or Edge.";
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError") return "The microphone is blocked. Click the icon at the left of the address bar, set Microphone to Allow, then reload. On Windows also check Settings > Privacy & security > Microphone.";
  if (name === "NotFoundError") return "No microphone was found. Connect one and try again.";
  if (name === "NotReadableError") return "Another app is using the microphone. Close it and try again.";
  return "The recording could not start. Try again.";
}

export function Recorder({ meetingId, locked, onSpeech, onActiveChange }: {
  meetingId: string; locked?: boolean; onSpeech?: (text: string, first: boolean) => void; onActiveChange?: (active: boolean) => void;
}) {
  const { data, store, insert, fail, canEdit } = useWorkspace();
  const [state, setState] = useState<"idle" | "starting" | "recording" | "paused" | "saving">("idle");
  const [seconds, setSeconds] = useState(0);
  const [unsaved, setUnsaved] = useState<{ blob: Blob; duration: number } | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const speech = useRef<ReturnType<typeof liveSpeech> | null>(null);
  // Time recorded before the current stretch, and when that stretch began. Pauses are not counted.
  const clock = useRef({ before: 0, since: 0 });
  const [agreed, setAgreed] = useState(false);
  const [allowOnline, setAllowOnline] = useState(false);
  const [speechNote, setSpeechNote] = useState("");
  const [latestSpeech, setLatestSpeech] = useState("");
  const alive = useRef(true);
  const items = data.recordings.filter((r) => r.meeting_id === meetingId);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      speech.current?.dispose();
      // Leaving the page stops the recorder, which saves what was captured and releases the microphone.
      if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
    };
  }, []);
  useEffect(() => { onActiveChange?.(state !== "idle"); }, [onActiveChange, state]);
  useEffect(() => {
    if (state !== "recording" && state !== "paused") return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    // Read from the clock: timers slow down in background tabs.
    const timer = setInterval(() => setSeconds(elapsed()), 500);
    // A sleeping screen would pause a long meeting, so keep it awake where the browser allows.
    let lock: WakeLockSentinel | undefined;
    const hold = () => void navigator.wakeLock?.request("screen").then((l) => { lock = l; }, () => {});
    hold();
    document.addEventListener("visibilitychange", hold);
    return () => { clearInterval(timer); window.removeEventListener("beforeunload", warn); document.removeEventListener("visibilitychange", hold); void lock?.release(); };
  }, [state]);

  const elapsed = () => clock.current.before + (clock.current.since ? (Date.now() - clock.current.since) / 1000 : 0);

  function pause() {
    if (recorder.current?.state === "recording") {
      recorder.current.pause();
      speech.current?.pause();
      clock.current = { before: elapsed(), since: 0 };
      setSeconds(clock.current.before);
      setState("paused");
    } else if (recorder.current?.state === "paused") {
      recorder.current.resume();
      speech.current?.resume();
      clock.current.since = Date.now();
      setState("recording");
    }
  }

  /** Adds audio recorded elsewhere, such as on a voice recorder or another phone. */
  async function addFile(file: File) {
    const url = URL.createObjectURL(file);
    const length = await new Promise<number>((done) => {
      const audio = new Audio();
      audio.preload = "metadata";
      audio.onloadedmetadata = () => done(Number.isFinite(audio.duration) ? Math.round(audio.duration) : 0);
      audio.onerror = () => done(-1);
      audio.src = url;
    });
    URL.revokeObjectURL(url);
    if (length < 0) return fail(new Error(`${file.name} is not audio this browser can read.`));
    await save(file, length, file.name);
  }

  async function save(blob: Blob, duration: number, name?: string) {
    setState("saving");
    try {
      const mime = blob.type || "audio/webm";
      const path = await store.upload("recordings", name ?? `meeting.${mime.includes("mp4") ? "m4a" : "webm"}`, blob, mime);
      const row = await insert("recordings", { meeting_id: meetingId, path, mime, duration_seconds: duration, size_bytes: blob.size, created_by: data.userId });
      setUnsaved(row ? null : { blob, duration });
    } catch (e) {
      setUnsaved({ blob, duration });
      fail(e);
    }
    setState("idle");
  }

  async function start() {
    setState("starting");
    setSpeechNote("");
    setLatestSpeech("");
    let stream: MediaStream | undefined;
    try {
      speech.current?.dispose();
      speech.current = null;
      const preparingSpeech = onSpeech ? prepareLiveSpeech(allowOnline) : null;
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const release = () => stream?.getTracks().forEach((t) => t.stop());
      if (!alive.current) return release();
      const chunks: Blob[] = [];
      // M4A plays almost everywhere after download; WebM is the fallback.
      const mimeType = ["audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/webm;codecs=opus"].find((t) => MediaRecorder.isTypeSupported(t));
      const next = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64000 });
      next.ondataavailable = (e) => chunks.push(e.data);
      next.onstop = () => { release(); const length = Math.round(elapsed()); clock.current = { before: 0, since: 0 }; void save(new Blob(chunks, { type: next.mimeType.split(";")[0] }), length); };
      clock.current = { before: 0, since: Date.now() };
      next.start(1000);
      recorder.current = next;
      setSeconds(0);
      setState("recording");
      if (!preparingSpeech || !onSpeech) return;
      setSpeechNote("Preparing live transcription…");
      const track = stream.getAudioTracks()[0];
      const recognition = await preparingSpeech;
      if (!alive.current || recorder.current !== next || next.state === "inactive") return;
      if (!recognition || !track) {
        setSpeechNote("Live transcription is unavailable. Audio is still recording.");
        return;
      }
      let first = true;
      speech.current = liveSpeech(recognition, track, (text) => {
        onSpeech(text, first);
        first = false;
        if (alive.current) setLatestSpeech(text);
      }, () => setSpeechNote("Live transcription stopped. The audio is still recording."));
      setSpeechNote("Transcribing into the minutes");
      if (next.state === "recording") speech.current.resume();
    } catch (e) {
      stream?.getTracks().forEach((track) => track.stop());
      setSpeechNote("");
      setState("idle");
      fail(new Error(microphoneProblem(e)));
    }
  }

  const live = state === "recording" || state === "paused";
  const action = live ? "Stop and save" : state === "saving" ? "Saving…" : state === "starting" ? "Waiting for the microphone…" : "Start recording";
  function stop() {
    speech.current?.pause();
    recorder.current?.stop();
    setSpeechNote("");
  }
  return (
    <section>
      <SectionTitle>Recordings</SectionTitle>
      <div className="card overflow-hidden">
        {canEdit && (!locked || live) && (
          <div className="flex flex-col items-center gap-3 border-b border-line p-4 text-center">
            {/* The red disc folds into a stop square while recording, as in Voice Memos. */}
            <button type="button" aria-label={action} onClick={live ? stop : start} disabled={!live && (state !== "idle" || !agreed)}
              className="pressable flex size-18 items-center justify-center rounded-full border-4 border-line disabled:cursor-not-allowed disabled:opacity-40">
              <span aria-hidden="true" className={`bg-danger transition-[width,height,border-radius] duration-300 ease-[var(--ease-glide)] ${live ? "size-7 rounded-md" : "size-14 rounded-[1.75rem]"}`} />
            </button>
            <p aria-live="polite" className="flex items-center gap-2 text-sm font-semibold">
              {state === "recording" && <span aria-hidden="true" className="live-dot size-2 rounded-full bg-danger" />}
              {action}{live && <span className="tabular text-muted">{formatDuration(seconds)}</span>}
            </p>
            {live && <button type="button" className="btn-quiet" onClick={pause}><Icon name={state === "paused" ? "play" : "pause"} className="size-4" />{state === "paused" ? "Resume" : "Pause"}</button>}
            {speechNote && <p role="status" className="text-sm text-accent">{state === "paused" && speech.current ? "Transcription paused" : speechNote}</p>}
            {live && latestSpeech && <p className="max-w-md text-sm text-muted">{latestSpeech}</p>}
            <p className="max-w-sm text-[0.8125rem] text-muted">{state === "paused" ? "Paused. Nothing is being recorded." : live ? "Keep this tab open until you stop." : "No time limit. Allow the microphone when your browser asks."}</p>
            {!live && (
              <label className="flex max-w-sm cursor-pointer items-start gap-3 rounded-2xl bg-sunken px-4 py-3 text-left text-[0.8125rem]">
                <input type="checkbox" className="check shrink-0" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
                <span><span className="block font-semibold">Everyone has agreed to be recorded</span>{CONSENT_NOTICE}</span>
              </label>
            )}
            {onSpeech && state === "idle" && <label className="flex max-w-sm cursor-pointer items-start gap-3 px-4 text-left text-[0.8125rem]">
              <input type="checkbox" className="check shrink-0" checked={allowOnline} onChange={(e) => setAllowOnline(e.target.checked)} />
              <span>Allow the browser’s online speech service if on-device transcription isn’t ready. The browser provider may process the audio.</span>
            </label>}
            {state === "idle" && <label className="btn-quiet cursor-pointer focus-within:outline-2 focus-within:outline-accent"><Icon name="upload" className="size-4" />Upload audio<input type="file" accept="audio/*,.m4a,.mp3,.wav,.ogg,.webm" className="sr-only" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void addFile(file); }} /></label>}
            {unsaved && state === "idle" && <button className="btn-quiet" onClick={() => void save(unsaved.blob, unsaved.duration)}>Retry saving last recording</button>}
          </div>
        )}
        <ul className="divide-y divide-line">
          {items.map((r) => <RecordingItem key={r.id} recording={r} title={formatDateTime(r.created_at)} detail={`${formatDuration(r.duration_seconds)} · ${formatBytes(r.size_bytes)}`} deletable={!locked} />)}
          {!items.length && <li className="px-4 py-4 text-[0.9375rem] text-muted">No recordings yet.</li>}
        </ul>
      </div>
    </section>
  );
}

/** One saved recording: play it, download it or delete it. */
export function RecordingItem({ recording, title, detail, deletable, children }: { recording: Recording; title: ReactNode; detail: ReactNode; deletable?: boolean; children?: ReactNode }) {
  const { data, store, remove, fail, canEdit } = useWorkspace();
  const [url, setUrl] = useState("");
  const meeting = data.meetings.find((m) => m.id === recording.meeting_id);
  async function play() {
    try {
      const next = await store.fileUrl("recordings", recording.path);
      if (!next) throw new Error("This recording is missing on this device.");
      setUrl(next);
    } catch (e) { fail(e); }
  }
  const download = () => void downloadStored(store, "recordings", recording.path, recordingFileName(meeting?.title ?? "meeting", recording.created_at, recording.mime)).catch(fail);
  return (
    <li className="px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 text-[0.9375rem] font-medium">{title}<span className="tabular block text-[0.8125rem] font-normal text-muted">{detail}</span></span>
        <span className="flex flex-wrap items-center gap-1 print:hidden">
          {children}
          <button type="button" className="btn-quiet" onClick={() => void play()}><Icon name="play" className="size-4" />Play</button>
          <button type="button" className="btn-quiet" onClick={download}><Icon name="download" className="size-4" />Download</button>
          {deletable && canEdit && <button type="button" aria-label="Delete recording" title="Delete recording" className="btn-danger px-3!" onClick={() => { if (window.confirm("Delete this recording? This cannot be undone.")) void remove("recordings", recording.id); }}><Icon name="trash" className="size-4" /></button>}
        </span>
      </div>
      {url && <audio className="rise mt-2 w-full print:hidden" controls autoPlay src={url} />}
    </li>
  );
}
