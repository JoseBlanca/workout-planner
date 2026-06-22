// Light tests for the sound cue: it must NOT throw when WebAudio / vibration are
// absent (the node test env has neither). Real audio/vibration is verified manually.

import { afterEach, describe, expect, it, vi } from "vitest";
import { __resetAudioForTest, playBeep, playEndCue, vibrate } from "../../src/lib/sound.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  // The cue uses a shared, lazily-created AudioContext; reset it between tests so a
  // stubbed constructor is picked up freshly each time.
  __resetAudioForTest();
});

describe("playBeep", () => {
  it("does not throw when AudioContext is absent", () => {
    expect(() => playBeep()).not.toThrow();
  });

  it("plays a two-note chime when AudioContext is present", () => {
    const start = vi.fn();
    const stop = vi.fn();
    const setValueAtTime = vi.fn();
    const ramp = vi.fn();
    // A chainable node: connect() returns a node so a.connect(b).connect(c) works.
    const node: { connect: (target: unknown) => unknown } = {
      connect: vi.fn(() => node),
    };
    const created = vi.fn();
    // A real class, not a vi.fn(): `new` on a vi.fn() ignores the returned object.
    class FakeCtx {
      currentTime = 0;
      destination = {};
      state = "running";
      constructor() {
        created();
      }
      resume() {
        return Promise.resolve();
      }
      createOscillator() {
        return {
          type: "sine",
          frequency: { value: 0 },
          connect: node.connect,
          start,
          stop,
          onended: null,
        };
      }
      createGain() {
        return {
          gain: { setValueAtTime, exponentialRampToValueAtTime: ramp },
          connect: node.connect,
        };
      }
      close() {
        return Promise.resolve();
      }
    }
    vi.stubGlobal("AudioContext", FakeCtx);
    expect(() => playBeep()).not.toThrow();
    expect(created).toHaveBeenCalledTimes(1);
    // The cue is two notes (a rising fifth): two oscillators started and stopped.
    expect(start).toHaveBeenCalledTimes(2);
    expect(stop).toHaveBeenCalledTimes(2);
  });

  it("reuses the shared AudioContext across repeated cues", () => {
    const created = vi.fn();
    const node: { connect: (target: unknown) => unknown } = { connect: vi.fn(() => node) };
    class FakeCtx {
      currentTime = 0;
      destination = {};
      state = "running";
      constructor() {
        created();
      }
      resume() {
        return Promise.resolve();
      }
      createOscillator() {
        return {
          type: "sine",
          frequency: { value: 0 },
          connect: node.connect,
          start: vi.fn(),
          stop: vi.fn(),
          onended: null,
        };
      }
      createGain() {
        return {
          gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
          connect: node.connect,
        };
      }
      close() {
        return Promise.resolve();
      }
    }
    vi.stubGlobal("AudioContext", FakeCtx);
    playBeep();
    playBeep();
    expect(created).toHaveBeenCalledTimes(1);
  });
});

describe("vibrate", () => {
  it("does not throw when navigator.vibrate is absent", () => {
    expect(() => vibrate(200)).not.toThrow();
  });

  it("calls navigator.vibrate when present", () => {
    const fn = vi.fn();
    vi.stubGlobal("navigator", { vibrate: fn });
    vibrate(150);
    expect(fn).toHaveBeenCalledWith(150);
  });
});

describe("playEndCue", () => {
  it("does not throw with no audio/vibration support", () => {
    expect(() => playEndCue()).not.toThrow();
  });
});
