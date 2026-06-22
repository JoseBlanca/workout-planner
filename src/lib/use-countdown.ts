// Timestamp-based countdown hook (spec §5.1). DRIFT-FREE: the remaining time is
// always computed from a target `endsAt` timestamp minus `Date.now()`, never by
// decrementing a counter on each tick. A `setInterval` only drives re-renders for the
// display; if a tick is late or coalesced, the displayed value is still correct
// because it is derived from the clock. `onEnd` fires EXACTLY ONCE when the remaining
// time reaches zero, and the interval is cleaned up on end and on unmount.
//
// The hook also takes an optional `paused` flag (driven by the run's pause state):
// while paused, the countdown is frozen and resumes from where it stopped, so the
// consumer needs no extra effects of its own.

import { useCallback, useEffect, useRef, useState } from "react";

/** Display tick interval. Remaining is derived from the clock, so this is cosmetic. */
const TICK_MS = 200;

/**
 * Seconds remaining until `endsAt`, given `now` (both ms). Rounds UP so a partial
 * second still reads as "1" rather than "0"; clamps at zero. Pure — unit-tested.
 */
export function remainingSeconds(endsAt: number, now: number): number {
  const ms = endsAt - now;
  if (ms <= 0) {
    return 0;
  }
  return Math.ceil(ms / 1000);
}

/** Options for `useCountdown`. */
export interface CountdownOptions {
  /** Total duration in seconds. */
  readonly seconds: number;
  /** Called exactly once when the countdown reaches zero (incl. via skip). */
  readonly onEnd: () => void;
  /** Start counting down immediately on mount (used for auto-start rests). */
  readonly autoStart?: boolean;
  /** When true, freeze the countdown; clearing it resumes from where it stopped. */
  readonly paused?: boolean;
}

/** The countdown surface consumed by the run view. */
export interface Countdown {
  /** Whole seconds remaining (display value). */
  readonly remaining: number;
  /** True while actively counting down. */
  readonly running: boolean;
  /** Begin the countdown from the full duration. */
  readonly start: () => void;
  /** Freeze the countdown, preserving the remaining time. */
  readonly pause: () => void;
  /** Continue a paused countdown from where it stopped. */
  readonly resume: () => void;
  /** End immediately: fires `onEnd` once and stops. */
  readonly skip: () => void;
}

export function useCountdown({
  seconds,
  onEnd,
  autoStart = false,
  paused = false,
}: CountdownOptions): Countdown {
  // The absolute time the countdown ends; null when not running. Derived value, not
  // a decremented counter — this is what makes it drift-free. Auto-start initializes
  // it lazily so no mount effect (and no missing-dep lint) is needed.
  const [endsAt, setEndsAt] = useState<number | null>(() =>
    autoStart ? Date.now() + seconds * 1000 : null,
  );
  // The frozen remaining ms while paused; null when not paused.
  const [pausedRemainingMs, setPausedRemainingMs] = useState<number | null>(null);
  // A monotonic "now" we re-read on each tick to recompute the display.
  const [now, setNow] = useState<number>(() => Date.now());

  // Guard so onEnd fires exactly once per countdown. Reset on each start.
  const endedRef = useRef(false);
  // Keep the latest onEnd without re-subscribing the interval each render.
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;

  const fireEnd = useCallback((): void => {
    if (!endedRef.current) {
      endedRef.current = true;
      onEndRef.current();
    }
  }, []);

  const start = useCallback((): void => {
    endedRef.current = false;
    setPausedRemainingMs(null);
    setNow(Date.now());
    setEndsAt(Date.now() + seconds * 1000);
  }, [seconds]);

  const pause = useCallback((): void => {
    setEndsAt((current) => {
      if (current === null) {
        return current;
      }
      setPausedRemainingMs(Math.max(0, current - Date.now()));
      return null;
    });
  }, []);

  const resume = useCallback((): void => {
    setPausedRemainingMs((remainingMs) => {
      if (remainingMs === null) {
        return remainingMs;
      }
      setNow(Date.now());
      setEndsAt(Date.now() + remainingMs);
      return null;
    });
  }, []);

  const skip = useCallback((): void => {
    setEndsAt(null);
    setPausedRemainingMs(null);
    fireEnd();
  }, [fireEnd]);

  // Freeze while `paused`; resume when it clears. Only pause an active countdown and
  // only auto-resume one we auto-paused (pausedRemainingMs set).
  useEffect(() => {
    if (paused) {
      pause();
    } else {
      resume();
    }
  }, [paused, pause, resume]);

  // The display ticker + zero detection. Only runs while counting down.
  useEffect(() => {
    if (endsAt === null) {
      return;
    }
    const tick = (): void => {
      const current = Date.now();
      setNow(current);
      if (current >= endsAt) {
        setEndsAt(null);
        fireEnd();
      }
    };
    // Tick once immediately in case the duration is already up.
    tick();
    const id = setInterval(tick, TICK_MS);
    return () => clearInterval(id);
  }, [endsAt, fireEnd]);

  const running = endsAt !== null;
  let remaining: number;
  if (endsAt !== null) {
    remaining = remainingSeconds(endsAt, now);
  } else if (pausedRemainingMs !== null) {
    remaining = Math.ceil(pausedRemainingMs / 1000);
  } else if (endedRef.current) {
    remaining = 0;
  } else {
    remaining = seconds;
  }

  return { remaining, running, start, pause, resume, skip };
}
