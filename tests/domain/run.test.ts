import { describe, expect, it } from "vitest";
import type { Step } from "../../src/domain/expand.ts";
import { type RunAction, runReducer, startRun } from "../../src/domain/run.ts";
import type { WorkoutRun } from "../../src/domain/types.ts";

// --- fixtures ------------------------------------------------------------

function setStep(name: string): Step {
  return {
    kind: "set",
    exerciseId: name,
    exerciseName: name,
    metric: { kind: "reps", reps: 10 },
    setNumber: 1,
    setCount: 1,
    blockName: "B",
    missing: false,
  };
}

function restStep(seconds: number): Step {
  return { kind: "rest", seconds, level: "set", label: "Rest" };
}

// set, rest, set, rest, set
const STEPS: readonly Step[] = [
  setStep("A"),
  restStep(30),
  setStep("B"),
  restStep(30),
  setStep("C"),
];

function freshRun(): WorkoutRun {
  return startRun("run-1", "w1", "2026-01-01T00:00:00.000Z");
}

function apply(run: WorkoutRun, actions: readonly RunAction[]): WorkoutRun {
  let state = run;
  for (const action of actions) {
    state = runReducer(state, action, STEPS);
  }
  return state;
}

// --- startRun ------------------------------------------------------------

describe("startRun", () => {
  it("creates a running state at index 0 with nothing completed", () => {
    const run = freshRun();
    expect(run.currentStepIndex).toBe(0);
    expect(run.completedStepIndices).toEqual([]);
    expect(run.status).toBe("running");
    expect(run.id).toBe("run-1");
    expect(run.workoutId).toBe("w1");
    expect(run.startedAt).toBe("2026-01-01T00:00:00.000Z");
  });
});

// --- happy path ----------------------------------------------------------

describe("runReducer — happy path", () => {
  it("completing/skipping through every step ends in finished", () => {
    const end = apply(freshRun(), [
      { type: "completeSet" }, // 0 set A -> 1
      { type: "skip" }, // 1 rest -> 2
      { type: "completeSet" }, // 2 set B -> 3
      { type: "skip" }, // 3 rest -> 4
      { type: "completeSet" }, // 4 set C -> finished
    ]);
    expect(end.status).toBe("finished");
    expect(end.completedStepIndices).toContain(0);
    expect(end.completedStepIndices).toContain(2);
    expect(end.completedStepIndices).toContain(4);
  });

  it("completing the last step finishes the run", () => {
    const atLast = apply(freshRun(), [
      { type: "next" },
      { type: "next" },
      { type: "next" },
      { type: "next" },
    ]);
    expect(atLast.currentStepIndex).toBe(4);
    const done = runReducer(atLast, { type: "completeSet" }, STEPS);
    expect(done.status).toBe("finished");
    expect(done.completedStepIndices).toContain(4);
  });
});

// --- completeSet marks completed -----------------------------------------

describe("runReducer — completeSet", () => {
  it("marks the current step completed and advances", () => {
    const next = runReducer(freshRun(), { type: "completeSet" }, STEPS);
    expect(next.completedStepIndices).toEqual([0]);
    expect(next.currentStepIndex).toBe(1);
  });

  it("does not duplicate a completed index", () => {
    const r1 = runReducer(freshRun(), { type: "completeSet" }, STEPS);
    const back = runReducer(r1, { type: "prev" }, STEPS);
    const again = runReducer(back, { type: "completeSet" }, STEPS);
    expect(again.completedStepIndices).toEqual([0]);
  });
});

// --- skip does NOT mark completed ----------------------------------------

describe("runReducer — skip", () => {
  it("advances without marking the skipped step completed", () => {
    const next = runReducer(freshRun(), { type: "skip" }, STEPS);
    expect(next.currentStepIndex).toBe(1);
    expect(next.completedStepIndices).toEqual([]);
  });

  it("skipping the last step finishes without marking it completed", () => {
    const atLast = apply(freshRun(), [
      { type: "next" },
      { type: "next" },
      { type: "next" },
      { type: "next" },
    ]);
    const done = runReducer(atLast, { type: "skip" }, STEPS);
    expect(done.status).toBe("finished");
    expect(done.completedStepIndices).not.toContain(4);
  });
});

// --- prev/next bounds ----------------------------------------------------

describe("runReducer — prev/next clamp at bounds", () => {
  it("next clamps at the last step (no out-of-range, stays running)", () => {
    const atLast = apply(freshRun(), [
      { type: "next" },
      { type: "next" },
      { type: "next" },
      { type: "next" },
      { type: "next" },
    ]);
    expect(atLast.currentStepIndex).toBe(4);
    expect(atLast.status).toBe("running");
  });

  it("prev clamps at the first step", () => {
    const atFirst = apply(freshRun(), [{ type: "prev" }, { type: "prev" }]);
    expect(atFirst.currentStepIndex).toBe(0);
  });

  it("next does not mark anything completed", () => {
    const next = runReducer(freshRun(), { type: "next" }, STEPS);
    expect(next.currentStepIndex).toBe(1);
    expect(next.completedStepIndices).toEqual([]);
  });
});

// --- pause/resume --------------------------------------------------------

describe("runReducer — pause/resume", () => {
  it("pause then resume preserves the index", () => {
    const moved = runReducer(freshRun(), { type: "next" }, STEPS);
    const paused = runReducer(moved, { type: "pause" }, STEPS);
    expect(paused.status).toBe("paused");
    expect(paused.currentStepIndex).toBe(1);
    const resumed = runReducer(paused, { type: "resume" }, STEPS);
    expect(resumed.status).toBe("running");
    expect(resumed.currentStepIndex).toBe(1);
  });

  it("resume on a finished run does not revive it", () => {
    const finished = runReducer({ ...freshRun(), status: "finished" }, { type: "resume" }, STEPS);
    expect(finished.status).toBe("finished");
  });

  it("completeSet is a no-op while paused (pause holds the current set)", () => {
    const paused = runReducer(freshRun(), { type: "pause" }, STEPS);
    const after = runReducer(paused, { type: "completeSet" }, STEPS);
    expect(after.currentStepIndex).toBe(0);
    expect(after.completedStepIndices).toEqual([]);
    expect(after.status).toBe("paused");
  });

  it("skip is a no-op while paused", () => {
    const paused = runReducer(freshRun(), { type: "pause" }, STEPS);
    const after = runReducer(paused, { type: "skip" }, STEPS);
    expect(after.currentStepIndex).toBe(0);
    expect(after.status).toBe("paused");
  });
});

// --- finish / abort ------------------------------------------------------

describe("runReducer — finish/abort", () => {
  it("finish sets status finished without moving the index", () => {
    const moved = runReducer(freshRun(), { type: "next" }, STEPS);
    const done = runReducer(moved, { type: "finish" }, STEPS);
    expect(done.status).toBe("finished");
    expect(done.currentStepIndex).toBe(1);
  });

  it("finish is idempotent", () => {
    const once = runReducer(freshRun(), { type: "finish" }, STEPS);
    const twice = runReducer(once, { type: "finish" }, STEPS);
    expect(twice).toEqual(once);
  });
});

// --- resume from a persisted mid-run state -------------------------------

describe("runReducer — resume from persisted state", () => {
  it("a persisted mid-run WorkoutRun resumes at its step with prior completed", () => {
    const persisted: WorkoutRun = {
      id: "run-1",
      workoutId: "w1",
      startedAt: "2026-01-01T00:00:00.000Z",
      currentStepIndex: 2,
      completedStepIndices: [0],
      status: "running",
    };
    // The reducer treats the persisted state as the single source of truth.
    expect(persisted.currentStepIndex).toBe(2);
    const next = runReducer(persisted, { type: "completeSet" }, STEPS);
    expect(next.completedStepIndices).toEqual([0, 2]);
    expect(next.currentStepIndex).toBe(3);
  });
});
