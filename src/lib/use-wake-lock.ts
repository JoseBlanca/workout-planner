// "Keep the screen awake" via the Wake Lock API (spec §5.1 / M8 optional), used by
// the RunView so the phone screen doesn't sleep mid-workout. FULLY feature-detected
// and NO-THROW: on a browser without `navigator.wakeLock` (or when a request is
// rejected) it silently does nothing — the run is unaffected.
//
// The browser auto-RELEASES a screen wake lock when the tab is hidden, so we
// re-acquire on `visibilitychange` when we become visible again. The only piece of
// pure logic is the re-acquire decision, extracted + tested below; the lock plumbing
// (an effect with listeners + cleanup) is manually verified.

import { useEffect } from "react";

/** The subset of the Wake Lock API we use (typed locally; lib.dom may lag). */
interface WakeLockSentinelLike {
  release(): Promise<void>;
  released: boolean;
}
interface WakeLockLike {
  request(type: "screen"): Promise<WakeLockSentinelLike>;
}

/**
 * Whether a screen wake lock should be HELD right now: only while the feature is
 * `active` (i.e. a run is in progress and not finished/paused-away) AND the document
 * is `visible`. A hidden document has its lock auto-released by the browser, so there
 * is nothing to hold until it becomes visible again. PURE.
 */
export function shouldHoldWakeLock(active: boolean, visibility: DocumentVisibilityState): boolean {
  return active && visibility === "visible";
}

function wakeLockApi(): WakeLockLike | null {
  const nav = globalThis.navigator as (Navigator & { wakeLock?: WakeLockLike }) | undefined;
  return nav?.wakeLock ?? null;
}

/**
 * Hold a screen wake lock while `active` is true (and re-acquire it when the tab
 * becomes visible again). Releases on `active === false`, on unmount, and is a
 * complete no-op when the API is missing. Never throws.
 */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    const api = wakeLockApi();
    if (api === null) {
      return; // Unsupported: nothing to do, no throw.
    }
    let sentinel: WakeLockSentinelLike | null = null;
    let cancelled = false;

    const acquire = (): void => {
      if (!shouldHoldWakeLock(active, document.visibilityState) || sentinel !== null) {
        return;
      }
      void api
        .request("screen")
        .then((s) => {
          if (cancelled) {
            void s.release().catch(() => {});
            return;
          }
          sentinel = s;
        })
        .catch(() => {
          // Rejected (e.g. low battery, not a user gesture): ignore.
        });
    };

    const release = (): void => {
      const s = sentinel;
      sentinel = null;
      if (s !== null && !s.released) {
        void s.release().catch(() => {});
      }
    };

    const onVisibility = (): void => {
      if (shouldHoldWakeLock(active, document.visibilityState)) {
        acquire();
      } else {
        // The browser auto-releases when hidden; drop our handle so we re-acquire.
        sentinel = null;
      }
    };

    if (active) {
      acquire();
      document.addEventListener("visibilitychange", onVisibility);
    }

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibility);
      release();
    };
  }, [active]);
}
