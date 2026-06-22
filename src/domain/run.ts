// Pure run state machine over a flat `Step[]` (spec §5, §5.1). The reducer advances
// an index over the step list, tracks which steps were completed, and derives the
// run `status`. It is the single source of truth: a persisted `WorkoutRun` round-trips
// through it, so a reload resumes exactly where the user left off.
//
// PURITY: no Date.now / no randomness inside the reducer. `startedAt` and the run id
// are provided by the caller (the component, at the edge). This keeps the machine
// fully deterministic and trivially testable.
//
// DECISIONS:
//   - `completeSet` marks the current step completed, THEN advances.
//   - `skip` advances WITHOUT marking the step completed (a skipped step was not done).
//   - `next` / `prev` move the cursor only, clamped to [0, steps.length-1], marking
//     nothing — they are manual navigation.
//   - Completing OR skipping the LAST step transitions status to "finished".
//   - `finish` (and `abort`, an alias here) set status "finished" without moving;
//     finishing is idempotent.
//   - `pause` / `resume` toggle between "running" and "paused" without moving the
//     index. `resume` on a finished run is a no-op (a finished run stays finished).

import type { WorkoutRun } from "./types.ts";
import { assertNever } from "./types.ts";

/** The run state the reducer operates on. It is exactly a `WorkoutRun`. */
export type RunState = WorkoutRun;

/** Actions that drive the run. Discriminated on `type`. */
export type RunAction =
  | { readonly type: "completeSet" } // reps Done, or a time countdown reached zero
  | { readonly type: "skip" } // skip the current step (e.g. a rest, or a set)
  | { readonly type: "next" } // manual: move forward one step
  | { readonly type: "prev" } // manual: move back one step
  | { readonly type: "pause" }
  | { readonly type: "resume" }
  | { readonly type: "finish" } // end the run now (also used for "abort")
  | { readonly type: "abort" };

/** Create a fresh run at the first step. `id`/`startedAt` are supplied by the edge. */
export function startRun(id: string, workoutId: string, startedAt: string): RunState {
  return {
    id,
    workoutId,
    startedAt,
    currentStepIndex: 0,
    completedStepIndices: [],
    status: "running",
  };
}

/** Add an index to the completed set without duplicates, keeping ascending order. */
function withCompleted(completed: readonly number[], index: number): readonly number[] {
  if (completed.includes(index)) {
    return completed;
  }
  return [...completed, index].sort((a, b) => a - b);
}

/** Clamp an index into the valid range for `steps`. Empty steps clamp to 0. */
function clampIndex(index: number, stepCount: number): number {
  if (stepCount === 0) {
    return 0;
  }
  return Math.min(Math.max(index, 0), stepCount - 1);
}

/**
 * Advance from `state`, optionally marking the current step completed. Moving past
 * the last step finishes the run (the cursor stays on the last step).
 */
function advance(state: RunState, stepCount: number, markCompleted: boolean): RunState {
  const completed = markCompleted
    ? withCompleted(state.completedStepIndices, state.currentStepIndex)
    : state.completedStepIndices;
  const isLast = state.currentStepIndex >= stepCount - 1;
  if (isLast) {
    return { ...state, completedStepIndices: completed, status: "finished" };
  }
  return {
    ...state,
    completedStepIndices: completed,
    currentStepIndex: state.currentStepIndex + 1,
  };
}

/** Pure run reducer. `steps` provides the bounds; the reducer never mutates state. */
export function runReducer(
  state: RunState,
  action: RunAction,
  steps: readonly unknown[],
): RunState {
  const stepCount = steps.length;
  switch (action.type) {
    case "completeSet":
      // Pause holds the run: a paused (or finished) run does not advance. The
      // user must resume first. This guards both the reps "Done" button and a
      // rest/time auto-advance from slipping through while paused.
      if (state.status !== "running") {
        return state;
      }
      return advance(state, stepCount, true);
    case "skip":
      if (state.status !== "running") {
        return state;
      }
      return advance(state, stepCount, false);
    case "next":
      return { ...state, currentStepIndex: clampIndex(state.currentStepIndex + 1, stepCount) };
    case "prev":
      return { ...state, currentStepIndex: clampIndex(state.currentStepIndex - 1, stepCount) };
    case "pause":
      if (state.status !== "running") {
        return state;
      }
      return { ...state, status: "paused" };
    case "resume":
      if (state.status !== "paused") {
        return state;
      }
      return { ...state, status: "running" };
    case "finish":
    case "abort":
      if (state.status === "finished") {
        return state;
      }
      return { ...state, status: "finished" };
    default:
      return assertNever(action);
  }
}
