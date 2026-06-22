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

/**
 * Play a short beep. Creates an AudioContext oscillator, ramps a brief tone, and
 * stops it. No-ops (never throws) when WebAudio is unavailable or construction fails.
 */
export function playBeep(): void {
  const Ctor = resolveAudioContextCtor();
  if (Ctor === null) {
    return;
  }
  try {
    const ctx = new Ctor();
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = 880; // A5 — clearly audible
    const now = ctx.currentTime;
    const duration = 0.18;
    // Quick attack then exponential decay to avoid an audible click.
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.3, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    oscillator.connect(gain).connect(ctx.destination);
    oscillator.start(now);
    oscillator.stop(now + duration);
    // Release the context shortly after the tone finishes.
    oscillator.onended = (): void => {
      void ctx.close().catch(() => {});
    };
  } catch {
    // A blocked/again-failed AudioContext must not break the run.
  }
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
