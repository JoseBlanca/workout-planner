// Short end-of-countdown cue (spec §5.1, §10[Q6]) via the WebAudio API — NO audio
// asset, no dependency. A brief tone ramped down to avoid a click. Both functions are
// side-effecty and DEFENSIVELY GUARDED: in an environment without WebAudio or
// `navigator.vibrate` they no-op rather than throw. Real audio/vibration is verified
// manually (it cannot be meaningfully unit-tested); the tests only assert no-throw
// when the APIs are absent.

/** The WebAudio constructor, if the environment provides one (incl. webkit prefix). */
type AudioContextCtor = typeof AudioContext;

function resolveAudioContextCtor(): AudioContextCtor | null {
  const w = globalThis as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

/** The two notes of the end cue: a rising perfect-fifth chime (A5 → E6). */
const CUE_NOTES: readonly {
  readonly freq: number;
  readonly start: number;
  readonly dur: number;
}[] = [
  { freq: 880, start: 0, dur: 0.12 }, // A5
  { freq: 1318.5, start: 0.11, dur: 0.2 }, // E6 — slight overlap for a smooth chime
];

/**
 * Play a short, pleasant two-note chime (a rising fifth) to signal a countdown
 * reached zero. Uses a shared AudioContext so the tone is reliable when fired
 * repeatedly mid-workout (creating a fresh context every time can be throttled by
 * the browser). Each note is a sine ramped up then down to avoid an audible click.
 * No-ops (never throws) when WebAudio is unavailable or construction fails.
 */
export function playBeep(): void {
  const ctx = sharedContext();
  if (ctx === null) {
    return;
  }
  try {
    // A suspended context (autoplay policy before a user gesture) can be resumed
    // from within the gesture that triggered the cue.
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    const base = ctx.currentTime;
    for (const note of CUE_NOTES) {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = note.freq;
      const t0 = base + note.start;
      const t1 = t0 + note.dur;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.3, t0 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t1);
      oscillator.connect(gain).connect(ctx.destination);
      oscillator.start(t0);
      oscillator.stop(t1);
    }
  } catch {
    // A blocked/failed AudioContext must not break the run.
  }
}

/** Lazily-created shared AudioContext, or null when WebAudio is unavailable. */
let cachedContext: AudioContext | null | undefined;
function sharedContext(): AudioContext | null {
  if (cachedContext !== undefined) {
    return cachedContext;
  }
  const Ctor = resolveAudioContextCtor();
  if (Ctor === null) {
    cachedContext = null;
    return null;
  }
  try {
    cachedContext = new Ctor();
  } catch {
    cachedContext = null;
  }
  return cachedContext;
}

/**
 * Vibrate for `ms` milliseconds when the browser supports it (feature-detected).
 * No-ops (never throws) otherwise.
 */
export function vibrate(ms: number): void {
  const nav = globalThis.navigator as Navigator | undefined;
  if (nav === undefined || typeof nav.vibrate !== "function") {
    return;
  }
  try {
    nav.vibrate(ms);
  } catch {
    // Some browsers throw if called outside a user gesture; ignore.
  }
}

/** Convenience cue used at every countdown zero: beep + a short vibration. */
export function playEndCue(): void {
  playBeep();
  vibrate(200);
}

/** TEST-ONLY: drop the cached AudioContext so a freshly-stubbed one is picked up. */
export function __resetAudioForTest(): void {
  cachedContext = undefined;
}
