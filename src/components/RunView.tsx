// Run view (spec §7.5): execute a workout step by step. The component is THIN — all
// sequencing lives in the tested pure layers:
//   - `expandWorkout` (domain/expand.ts) flattens the workout into a Step[].
//   - `runReducer` (domain/run.ts) advances the index / tracks completed / status.
//   - `useCountdown` (lib/use-countdown.ts) drives time-set and rest countdowns.
//   - `playEndCue` (lib/sound.ts) sounds at zero.
// This component only wires hooks, persistence (the WorkoutRun in the store, so a
// reload RESUMES), the timer and the sound.
//
// PERSIST/RESUME: the run lives in local state but is mirrored to `store.currentRun`
// on every change. On mount, if the persisted run matches this workout and is not
// finished, we resume from it; otherwise we start fresh. (The reducer is the single
// source of truth, so a persisted mid-run state lands on the right step.)
//
// MISSING REFS render a clear placeholder (never crash). A bad :workoutId shows a
// not-found message. Layout, real audio, the real countdown and reload-resume are
// verified MANUALLY (noted in the milestone summary).

import { type ReactNode, useEffect, useMemo, useState } from "react";
import { expandWorkout, type SetStep, type Step } from "../domain/expand.ts";
import { type RunAction, runReducer, startRun } from "../domain/run.ts";
import type { Block, Exercise, Workout, WorkoutRun } from "../domain/types.ts";
import { renderMarkdown } from "../lib/markdown.ts";
import { formatRoute } from "../lib/router.ts";
import { playEndCue } from "../lib/sound.ts";
import { useCountdown } from "../lib/use-countdown.ts";
import { storeApi, useStore } from "../lib/use-store.ts";
import { useWakeLock } from "../lib/use-wake-lock.ts";
import { useWorkouts } from "./use-workouts.ts";

interface RunViewProps {
  readonly workoutId: string;
}

function mapById<T extends { id: string }>(items: readonly T[]): Map<string, T> {
  return new Map(items.map((i) => [i.id, i]));
}

/** Persist the run to the store's `currentRun` (best-effort; guard failures). */
function persistRun(run: WorkoutRun | null): void {
  const current = storeApi.getSnapshot();
  if (current.currentRun === run) {
    return;
  }
  storeApi.setStore({ ...current, currentRun: run });
}

export function RunView({ workoutId }: RunViewProps): ReactNode {
  const { workouts, blocks, exercises, seedLoaded } = useWorkouts();
  const workout = workouts.find((w) => w.id === workoutId);

  if (workout === undefined) {
    // Seed may still be loading; only declare not-found once it has loaded.
    if (!seedLoaded) {
      return <section className="run-view" />;
    }
    return (
      <section className="run-view">
        <h1>Workout not found</h1>
        <p className="app-shell__note">
          No workout with id <code>{workoutId}</code> exists.
        </p>
        <a href={formatRoute({ kind: "workouts" })}>Back to workouts</a>
      </section>
    );
  }

  return <RunSession workout={workout} blocks={blocks} exercises={exercises} />;
}

interface SessionProps {
  readonly workout: Workout;
  readonly blocks: readonly Block[];
  readonly exercises: readonly Exercise[];
}

function RunSession({ workout, blocks, exercises }: SessionProps): ReactNode {
  const steps = useMemo(
    () => expandWorkout(workout, mapById(blocks), mapById(exercises)),
    [workout, blocks, exercises],
  );

  // Initialize from a matching persisted run, else start fresh. Done once: the run is
  // then owned locally and mirrored back to the store.
  const persisted = useStore().currentRun;
  const [run, setRun] = useState<WorkoutRun>(() => {
    if (
      persisted !== null &&
      persisted.workoutId === workout.id &&
      persisted.status !== "finished"
    ) {
      return persisted;
    }
    return startRun(crypto.randomUUID(), workout.id, new Date().toISOString());
  });

  // Mirror the run to the store so a reload resumes. A finished run is NOT persisted
  // (and is cleared by FinishedView), so a reload after finishing starts fresh.
  useEffect(() => {
    if (run.status !== "finished") {
      persistRun(run);
    }
  }, [run]);

  const dispatch = (action: RunAction): void => {
    setRun((prev) => runReducer(prev, action, steps));
  };

  // Keep the phone screen awake while the run is live (not finished). Feature-detected
  // and no-throw; a paused run still holds the lock so the screen stays on between sets.
  useWakeLock(steps.length > 0 && run.status !== "finished");

  if (steps.length === 0) {
    return (
      <section className="run-view">
        <h1>{workout.name}</h1>
        <p className="app-shell__note">This workout has no steps to run.</p>
        <a href={formatRoute({ kind: "workout-detail", id: workout.id })}>Back to workout</a>
      </section>
    );
  }

  if (run.status === "finished") {
    return <FinishedView workout={workout} />;
  }

  const current = steps[run.currentStepIndex];
  if (current === undefined) {
    // Out-of-range (e.g. a persisted index beyond a now-shorter step list): finish safely.
    return <FinishedView workout={workout} />;
  }

  const next = steps[run.currentStepIndex + 1];

  return (
    <section className="run-view">
      <RunHeader workout={workout} index={run.currentStepIndex} total={steps.length} />
      <StepCard
        // Remount the step card per step so the countdown resets cleanly.
        key={run.currentStepIndex}
        step={current}
        paused={run.status === "paused"}
        onCompleteSet={() => dispatch({ type: "completeSet" })}
        onSkip={() => dispatch({ type: "skip" })}
      />
      <NextPeek next={next} />
      <RunControls run={run} stepCount={steps.length} dispatch={dispatch} />
    </section>
  );
}

// --- header / progress ---------------------------------------------------

interface HeaderProps {
  readonly workout: Workout;
  readonly index: number;
  readonly total: number;
}

function RunHeader({ workout, index, total }: HeaderProps): ReactNode {
  const stepNumber = index + 1;
  const pct = total > 0 ? Math.round((stepNumber / total) * 100) : 0;
  return (
    <header className="run-view__head">
      <h1>{workout.name}</h1>
      <p className="run-view__progress">
        Step {stepNumber} of {total}
      </p>
      <div
        className="run-view__bar"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={stepNumber}
        aria-label={`Step ${stepNumber} of ${total}`}
      >
        <div className="run-view__bar-fill" style={{ width: `${pct}%` }} />
      </div>
    </header>
  );
}

// --- the current step ----------------------------------------------------

interface StepCardProps {
  readonly step: Step;
  readonly paused: boolean;
  readonly onCompleteSet: () => void;
  readonly onSkip: () => void;
}

function StepCard({ step, paused, onCompleteSet, onSkip }: StepCardProps): ReactNode {
  if (step.kind === "rest") {
    return <RestCard step={step} paused={paused} onEnd={onSkip} />;
  }
  return <SetCard step={step} paused={paused} onDone={onCompleteSet} />;
}

function exerciseImageSrc(image: Exercise["image"]): string | null {
  if (image === undefined) {
    return null;
  }
  return image.kind === "repo" ? `${import.meta.env.BASE_URL}${image.path}` : image.dataUrl;
}

/** Render trusted markdown HTML. `renderMarkdown` escapes + allowlists its output. */
function MarkdownBlock({ markdown }: { readonly markdown: string }): ReactNode {
  const html = renderMarkdown(markdown);
  // biome-ignore lint/security/noDangerouslySetInnerHtml: renderMarkdown guarantees escaped, sanitized HTML.
  return <div className="run-step__text" dangerouslySetInnerHTML={{ __html: html }} />;
}

interface SetCardProps {
  readonly step: SetStep;
  readonly paused: boolean;
  readonly onDone: () => void;
}

function SetCard({ step, paused, onDone }: SetCardProps): ReactNode {
  const src = exerciseImageSrc(step.exerciseImage);
  return (
    <div className={`run-step run-step--set${step.missing ? " run-step--missing" : ""}`}>
      <div className="run-step__context">
        {step.blockName} · set {step.setNumber} of {step.setCount}
      </div>
      <h2 className="run-step__title">{step.exerciseName}</h2>
      {step.missing ? (
        <p className="app-shell__note">
          This step references something that no longer exists. Skip it or move on.
        </p>
      ) : null}
      {src !== null ? <img className="run-step__image" src={src} alt="" /> : null}
      {step.exerciseText !== undefined && step.exerciseText !== "" ? (
        <MarkdownBlock markdown={step.exerciseText} />
      ) : null}
      {step.metric.kind === "reps" ? (
        <RepsSet reps={step.metric.reps} onDone={onDone} />
      ) : (
        <TimeSet seconds={step.metric.seconds} paused={paused} onDone={onDone} />
      )}
    </div>
  );
}

interface RepsSetProps {
  readonly reps: number;
  readonly onDone: () => void;
}

function RepsSet({ reps, onDone }: RepsSetProps): ReactNode {
  return (
    <div className="run-step__metric">
      <div className="run-step__reps">{reps} reps</div>
      <button
        type="button"
        className="run-step__primary"
        onClick={onDone}
        aria-label={`Done — ${reps} reps`}
      >
        Done
      </button>
    </div>
  );
}

interface TimeSetProps {
  readonly seconds: number;
  readonly paused: boolean;
  readonly onDone: () => void;
}

function TimeSet({ seconds, paused, onDone }: TimeSetProps): ReactNode {
  // A time set is started by the user (tap Start); the rest auto-starts (RestCard).
  // The hook freezes/resumes itself off the run-level `paused` flag.
  const countdown = useCountdown({ seconds, onEnd: () => withCue(onDone), paused });

  return (
    <div className="run-step__metric">
      <div
        className="run-step__countdown"
        role="timer"
        aria-live="off"
        aria-label={`${countdown.remaining} seconds remaining`}
      >
        {countdown.remaining}
      </div>
      {!countdown.running && countdown.remaining === seconds ? (
        <button type="button" className="run-step__primary" onClick={countdown.start}>
          Start ({seconds}s)
        </button>
      ) : (
        <button type="button" className="run-step__secondary" onClick={countdown.skip}>
          Skip timer
        </button>
      )}
    </div>
  );
}

interface RestCardProps {
  readonly step: Extract<Step, { kind: "rest" }>;
  readonly paused: boolean;
  readonly onEnd: () => void;
}

function RestCard({ step, paused, onEnd }: RestCardProps): ReactNode {
  // Rest auto-starts and auto-advances at zero (with a cue), with a Skip to end early.
  // The hook freezes/resumes itself off the run-level `paused` flag.
  const countdown = useCountdown({
    seconds: step.seconds,
    onEnd: () => withCue(onEnd),
    autoStart: true,
    paused,
  });

  return (
    <div className="run-step run-step--rest">
      <div className="run-step__context">{step.label}</div>
      <h2 className="run-step__title">Rest</h2>
      <div
        className="run-step__countdown run-step__countdown--rest"
        role="timer"
        aria-live="off"
        aria-label={`Rest: ${countdown.remaining} seconds remaining`}
      >
        {countdown.remaining}
      </div>
      {step.nextExerciseName !== undefined ? (
        <p className="app-shell__note">Next: {step.nextExerciseName}</p>
      ) : null}
      <button type="button" className="run-step__primary" onClick={countdown.skip}>
        Skip rest
      </button>
    </div>
  );
}

/** Play the end cue, then run the advance callback. */
function withCue(advance: () => void): void {
  playEndCue();
  advance();
}

// --- next peek + controls ------------------------------------------------

function NextPeek({ next }: { readonly next: Step | undefined }): ReactNode {
  if (next === undefined) {
    return <p className="run-view__next">Last step — finish strong!</p>;
  }
  const label =
    next.kind === "rest"
      ? `Rest ${next.seconds}s`
      : `${next.exerciseName} (set ${next.setNumber}/${next.setCount})`;
  return <p className="run-view__next">Up next: {label}</p>;
}

interface ControlsProps {
  readonly run: WorkoutRun;
  readonly stepCount: number;
  readonly dispatch: (action: RunAction) => void;
}

function RunControls({ run, stepCount, dispatch }: ControlsProps): ReactNode {
  const paused = run.status === "paused";
  return (
    <div className="run-view__controls" role="toolbar" aria-label="Run controls">
      <button
        type="button"
        onClick={() => dispatch({ type: "prev" })}
        disabled={run.currentStepIndex === 0}
      >
        Prev
      </button>
      <button
        type="button"
        onClick={() => dispatch({ type: "next" })}
        disabled={run.currentStepIndex >= stepCount - 1}
      >
        Next
      </button>
      {paused ? (
        <button type="button" onClick={() => dispatch({ type: "resume" })}>
          Resume
        </button>
      ) : (
        <button type="button" onClick={() => dispatch({ type: "pause" })}>
          Pause
        </button>
      )}
      <button type="button" onClick={() => dispatch({ type: "finish" })}>
        Finish
      </button>
      <button type="button" className="run-view__abort" onClick={() => dispatch({ type: "abort" })}>
        Abort
      </button>
    </div>
  );
}

// --- finished ------------------------------------------------------------

function FinishedView({ workout }: { readonly workout: Workout }): ReactNode {
  // Clear the persisted run so a reload doesn't resume a finished session.
  useEffect(() => {
    persistRun(null);
  }, []);
  return (
    <section className="run-view run-view--done">
      <h1>Workout complete</h1>
      <p className="app-shell__note">Nice work finishing {workout.name}.</p>
      <div className="exercise-editor__actions">
        <a className="button" href={formatRoute({ kind: "workout-detail", id: workout.id })}>
          Back to workout
        </a>
        <a className="button" href={formatRoute({ kind: "workouts" })}>
          All workouts
        </a>
      </div>
    </section>
  );
}
