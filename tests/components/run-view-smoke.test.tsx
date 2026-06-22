// @vitest-environment jsdom
// Smoke test for RunView via react-dom (no testing-library). It seeds a device
// workout + block + exercise into the store, mounts the run view at #/run/:id, and
// asserts the first step renders and a Done click advances. Layout, real audio, the
// real countdown and reload-resume are verified MANUALLY.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../src/components/App.tsx";
import type { ContentHash } from "../../src/domain/types.ts";
import { storeApi } from "../../src/lib/use-store.ts";
import { createFakeStorage } from "../fakes/storage.ts";

let container: HTMLDivElement;
let root: Root;

const EXERCISE = {
  id: "e1",
  name: "Push-up",
  metricKind: "reps" as const,
  source: "device" as const,
  contentHash: "h" as ContentHash,
};
const BLOCK = {
  id: "b1",
  name: "Block",
  items: [
    {
      exerciseId: "e1",
      sets: 2,
      metric: { kind: "reps" as const, reps: 10 },
      restSecondsBetweenSets: 0,
    },
  ],
  source: "device" as const,
  contentHash: "h" as ContentHash,
};
const WORKOUT = {
  id: "w1",
  name: "My Workout",
  blockRefs: ["b1"],
  restSecondsBetweenExercises: 0,
  restSecondsBetweenBlocks: 0,
  createdAt: "2026-01-01T00:00:00.000Z",
  source: "device" as const,
  contentHash: "h" as ContentHash,
};

beforeEach(() => {
  // This jsdom config has no localStorage; inject a fake so the singleton store
  // (read lazily by the store layer) persists. Stub fetch so loadSeed resolves and
  // `seedLoaded` flips true (needed by the not-found path).
  vi.stubGlobal("localStorage", createFakeStorage());
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.reject(new Error("no network in test"))),
  );
  storeApi.setStore({
    schemaVersion: 1,
    exercises: [EXERCISE],
    blocks: [BLOCK],
    workouts: [WORKOUT],
    currentRun: null,
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  storeApi.setStore({
    schemaVersion: 1,
    exercises: [],
    blocks: [],
    workouts: [],
    currentRun: null,
  });
  vi.unstubAllGlobals();
});

function mount(hash: string): HTMLElement {
  window.location.hash = hash;
  act(() => {
    root.render(<App />);
  });
  return container;
}

function clickButton(el: HTMLElement, label: string): void {
  const button = Array.from(el.querySelectorAll("button")).find(
    (b) => b.textContent?.trim() === label,
  );
  if (button === undefined) {
    throw new Error(`No button labelled "${label}"`);
  }
  act(() => {
    button.click();
  });
}

describe("RunView", () => {
  it("renders the first set step and progress for a real workout", () => {
    const el = mount("#/run/w1");
    expect(el.querySelector(".run-view__head h1")?.textContent).toBe("My Workout");
    expect(el.querySelector(".run-view__progress")?.textContent).toContain("Step 1 of 2");
    expect(el.querySelector(".run-step__title")?.textContent).toBe("Push-up");
    expect(el.querySelector(".run-step__reps")?.textContent).toBe("10 reps");
  });

  it("advances to the next step when Done is clicked", () => {
    const el = mount("#/run/w1");
    clickButton(el, "Done");
    expect(el.querySelector(".run-view__progress")?.textContent).toContain("Step 2 of 2");
  });

  it("finishes after completing the last step and clears the persisted run", () => {
    const el = mount("#/run/w1");
    clickButton(el, "Done"); // step 1 -> 2
    clickButton(el, "Done"); // step 2 -> finished
    expect(el.querySelector(".run-view--done h1")?.textContent).toBe("Workout complete");
    expect(storeApi.getSnapshot().currentRun).toBeNull();
  });

  it("persists the run so a remount resumes mid-workout", () => {
    const el = mount("#/run/w1");
    clickButton(el, "Done"); // advance to step 2
    const persisted = storeApi.getSnapshot().currentRun;
    expect(persisted?.currentStepIndex).toBe(1);
    // Remount: should resume at step 2, not restart.
    act(() => {
      root.unmount();
    });
    root = createRoot(container);
    const el2 = mount("#/run/w1");
    expect(el2.querySelector(".run-view__progress")?.textContent).toContain("Step 2 of 2");
  });

  it("shows a not-found message for a workout that does not exist", async () => {
    const el = mount("#/run/does-not-exist");
    // The not-found state only shows once the (failed/empty) seed load resolves.
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(el.querySelector("main h1")?.textContent).toBe("Workout not found");
  });
});
