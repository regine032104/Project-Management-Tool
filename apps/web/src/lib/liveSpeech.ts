type SpeechResult = { isFinal: boolean; 0: { transcript: string } };
type SpeechResultEvent = { resultIndex: number; results: ArrayLike<SpeechResult> };
type SpeechRecognition = {
  lang: string;
  continuous: boolean;
  processLocally?: boolean;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(track: MediaStreamTrack): void;
  stop(): void;
  abort(): void;
};
type LanguagePack = { langs: string[]; processLocally: true };
type RecognitionConstructor = {
  new (): SpeechRecognition;
  available?(options: LanguagePack): Promise<"available" | "downloadable" | "downloading" | "unavailable">;
  install?(options: LanguagePack): Promise<boolean>;
};
type SpeechWindow = Window & { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };

export async function prepareLiveSpeech(allowOnline: boolean) {
  const browser = window as SpeechWindow;
  const Recognition = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  if (!Recognition) return null;
  const language = navigator.language || "en-US";
  if (Recognition.available) {
    const languages = /^en-/i.test(language) && language !== "en-US" ? [language, "en-US"] : [language];
    for (const lang of languages) {
      const options: LanguagePack = { langs: [lang], processLocally: true };
      try {
        const pack = await Recognition.available(options);
        if (pack === "available" || (!allowOnline && (pack === "downloadable" || pack === "downloading") && await Recognition.install?.(options))) {
          return { Recognition, lang, local: true };
        }
      } catch {
        // An unavailable language pack still lets the regular audio recording start.
      }
    }
  }
  return allowOnline ? { Recognition, lang: language, local: false } : null;
}

export function liveSpeech({ Recognition, lang, local }: NonNullable<Awaited<ReturnType<typeof prepareLiveSpeech>>>,
  track: MediaStreamTrack, onText: (value: string) => void, onProblem: () => void) {
  let current: SpeechRecognition | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let active = false;
  let failed = false;
  let disposed = false;

  function begin() {
    if (!active || current || failed || track.readyState !== "live") return;
    const speech = new Recognition();
    current = speech;
    speech.lang = lang;
    speech.continuous = true;
    if (local) speech.processLocally = true;
    speech.onresult = ({ results, resultIndex }) => {
      if (disposed || current !== speech) return;
      const words: string[] = [];
      for (let i = resultIndex; i < results.length; i += 1) {
        const result = results[i];
        if (result.isFinal && result[0].transcript.trim()) words.push(result[0].transcript.trim());
      }
      if (words.length) onText(words.join(" "));
    };
    speech.onerror = ({ error }) => {
      if (error === "no-speech" || disposed || !active) return;
      failed = true;
      onProblem();
    };
    speech.onend = () => {
      current = null;
      if (active && !failed) retry = setTimeout(begin, 300);
    };
    try {
      speech.start(track);
    } catch {
      failed = true;
      current = null;
      onProblem();
    }
  }

  return {
    resume() {
      active = true;
      begin();
    },
    pause() {
      active = false;
      clearTimeout(retry);
      current?.stop();
    },
    dispose() {
      active = false;
      disposed = true;
      clearTimeout(retry);
      current?.abort();
    },
  };
}
