// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { remainingSeconds, useCountdown } from "../../src/lib/use-countdown.ts";

// --- pure helper ---------------------------------------------------------

describe("remainingSeconds", () => {
  it("returns the full duration at the start", () => {
    expect(remainingSeconds(10_000, 0)).toBe(10);
  });

  it("rounds up so a partial second still shows", () => {
    expect(remainingSeconds(10_000, 500)).toBe(10);
    expect(remainingSeconds(10_000, 1_000)).toBe(9);
    expect(remainingSeconds(10_000, 9_500)).toBe(1);
  });

  it("never goes below zero", () => {
    expect(remainingSeconds(10_000, 10_000)).toBe(0);
    expect(remainingSeconds(10_000, 12_000)).toBe(0);
  });
});

// --- hook harness --------------------------------------------------------

interface Captured {
  remaining: number;
  running: boolean;
  start: () => void;
  pause: () => void;
  resume: () => void;
  skip: () => void;
}

function harness(seconds: number, onEnd: () => void, autoStart = false) {
  const captured: Captured = {
    remaining: seconds,
    running: false,
    start: () => {},
    pause: () => {},
    resume: () => {},
    skip: () => {},
  };
  function Probe(): null {
    const c = useCountdown({ seconds, onEnd, autoStart });
    captured.remaining = c.remaining;
    captured.running = c.running;
    captured.start = c.start;
    captured.pause = c.pause;
    captured.resume = c.resume;
    captured.skip = c.skip;
    return null;
  }
  return { captured, Probe };
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  vi.useRealTimers();
});

function advance(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

describe("useCountdown", () => {
  it("counts down as fake time advances after start", () => {
    const onEnd = vi.fn();
    const { captured, Probe } = harness(5, onEnd);
    act(() => {
      root.render(<Probe />);
    });
    expect(captured.remaining).toBe(5);
    act(() => {
      captured.start();
    });
    advance(1_000);
    expect(captured.remaining).toBe(4);
    advance(2_000);
    expect(captured.remaining).toBe(2);
  });

  it("fires onEnd exactly once at zero (not before, not twice)", () => {
    const onEnd = vi.fn();
    const { captured, Probe } = harness(3, onEnd);
    act(() => {
      root.render(<Probe />);
    });
    act(() => {
      captured.start();
    });
    advance(2_000);
    expect(onEnd).not.toHaveBeenCalled();
    advance(1_000);
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(captured.remaining).toBe(0);
    // Further ticks must not re-fire.
    advance(5_000);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it("auto-starts when autoStart is set", () => {
    const onEnd = vi.fn();
    const { captured, Probe } = harness(2, onEnd, true);
    act(() => {
      root.render(<Probe />);
    });
    expect(captured.running).toBe(true);
    advance(2_000);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it("pause freezes the remaining; resume continues", () => {
    const onEnd = vi.fn();
    const { captured, Probe } = harness(5, onEnd);
    act(() => {
      root.render(<Probe />);
    });
    act(() => {
      captured.start();
    });
    advance(2_000);
    expect(captured.remaining).toBe(3);
    act(() => {
      captured.pause();
    });
    advance(3_000); // time passes while paused
    expect(captured.remaining).toBe(3); // frozen
    expect(captured.running).toBe(false);
    act(() => {
      captured.resume();
    });
    advance(3_000);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it("skip ends immediately and fires onEnd once", () => {
    const onEnd = vi.fn();
    const { captured, Probe } = harness(30, onEnd);
    act(() => {
      root.render(<Probe />);
    });
    act(() => {
      captured.start();
    });
    advance(1_000);
    act(() => {
      captured.skip();
    });
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(captured.remaining).toBe(0);
    advance(5_000);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it("leaves no timer running after unmount (no further onEnd)", () => {
    const onEnd = vi.fn();
    const { captured, Probe } = harness(3, onEnd);
    act(() => {
      root.render(<Probe />);
    });
    act(() => {
      captured.start();
    });
    advance(1_000);
    act(() => {
      root.unmount();
    });
    advance(10_000);
    expect(onEnd).not.toHaveBeenCalled();
  });
});
