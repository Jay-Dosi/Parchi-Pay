export interface SpeechRecognitionSupport {
  supported: boolean;
  secureContext: boolean;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechCtor = new () => SpeechRecognitionLike;

function getSpeechCtor(): SpeechCtor | null {
  const w = window as unknown as {
    SpeechRecognition?: SpeechCtor;
    webkitSpeechRecognition?: SpeechCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function checkSpeechSupport(): SpeechRecognitionSupport {
  if (typeof window === 'undefined') {
    return { supported: false, secureContext: false };
  }
  const secureContext = Boolean(window.isSecureContext);
  const supported = Boolean(getSpeechCtor()) && secureContext;
  return { supported, secureContext };
}

export function createSpeechController(opts: {
  lang: 'hi-IN' | 'en-IN';
  onInterim: (transcript: string, isFinal: boolean) => void;
  onEnd?: () => void;
  onStateChange: (listening: boolean) => void;
  onError: (msg: string) => void;
}) {
  let rec: SpeechRecognitionLike | null = null;
  let active = false;
  let endTimer: number | undefined;

  return {
    start() {
      const Ctor = getSpeechCtor();
      if (!Ctor || !window.isSecureContext) {
        opts.onError('Speech recognition unavailable');
        return;
      }
      if (active) return;
      rec = new Ctor();
      rec.lang = opts.lang;
      rec.continuous = true;
      rec.interimResults = true;
      active = true;
      opts.onStateChange(true);

      rec.onresult = (ev) => {
        let finalPart = '';
        let interimPart = '';
        for (let i = 0; i < ev.results.length; i++) {
          const r = ev.results[i]!;
          const txt = r[0]?.transcript ?? '';
          if (r.isFinal) finalPart += txt + ' ';
          else interimPart += txt;
        }
        const combined = (finalPart + interimPart).trim();
        const last = ev.results[ev.results.length - 1];
        opts.onInterim(combined, Boolean(last?.isFinal));
        if (endTimer !== undefined) window.clearTimeout(endTimer);
        if (last?.isFinal) {
          const currentRec = rec;
          endTimer = window.setTimeout(() => {
            if (active && currentRec) {
              try {
                currentRec.stop();
              } catch {
                // Recognition may already have ended.
              }
            }
          }, 1800);
        }
      };

      rec.onerror = (ev) => {
        if (endTimer !== undefined) window.clearTimeout(endTimer);
        active = false;
        opts.onStateChange(false);
        opts.onError(ev.error || 'mic_error');
      };

      rec.onend = () => {
        if (endTimer !== undefined) window.clearTimeout(endTimer);
        active = false;
        opts.onStateChange(false);
        opts.onEnd?.();
      };

      try {
        rec.start();
      } catch {
        active = false;
        opts.onStateChange(false);
      }
    },
    stop() {
      if (endTimer !== undefined) window.clearTimeout(endTimer);
      if (rec && active) {
        try {
          rec.stop();
        } catch {
          // ignore
        }
      }
      active = false;
      opts.onStateChange(false);
    },
  };
}
