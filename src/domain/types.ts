// Domain model for workout-planner. See spec §5.
//
// All entities carry a derived `contentHash` used for content-based identity and
// dedup on seeding/import (see spec §6.1). Hashes are computed in `content-hash.ts`.

/**
 * A content hash. Structurally a string, but branded so it cannot be confused
 * with arbitrary strings (ids, names, etc.). Produced only by `toContentHash`.
 */
export type ContentHash = string & { readonly __brand: "ContentHash" };

/** How a set is measured: by a count of reps, or by a duration in seconds. */
export type MetricKind = "reps" | "time";

/** A concrete prescription for one set: how many reps, or how many seconds. */
export type SetMetric =
  | { readonly kind: "reps"; readonly reps: number }
  | { readonly kind: "time"; readonly seconds: number };

/**
 * The image attached to an exercise.
 * - `repo`: a seed exercise's image, a file under `public/exercises/images/`.
 * - `pasted`: an app-created exercise's image, pasted from the clipboard.
 */
export type ExerciseImage =
  | { readonly kind: "repo"; readonly path: string }
  | { readonly kind: "pasted"; readonly dataUrl: string };

/** Where an entity originated. */
export type Source = "seed" | "device";

/**
 * An exercise: the basic unit. Shipped in the repo or created in the app, and
 * immutable — editing one produces a new exercise (a new id/hash). Only `name`
 * is required; everything else is optional.
 */
export interface Exercise {
  readonly id: string;
  readonly name: string;
  readonly text?: string;
  readonly image?: ExerciseImage;
  readonly metricKind?: MetricKind;
  readonly defaultMetric?: SetMetric;
  readonly defaultSets?: number;
  readonly defaultRestSeconds?: number;
  readonly tags?: readonly string[];
  readonly source: Source;
  readonly contentHash: ContentHash;
}

/** An exercise as configured within a block: how to perform it here. */
export interface BlockItem {
  readonly exerciseId: string;
  readonly sets: number;
  readonly metric: SetMetric;
  readonly restSecondsBetweenSets: number;
}

/** An ordered, reusable list of one or more block items. */
export interface Block {
  readonly id: string;
  readonly name: string;
  readonly items: readonly BlockItem[];
  readonly source: Source;
  readonly contentHash: ContentHash;
}

/** An ordered list of blocks (by reference) plus rest times: a prepared session. */
export interface Workout {
  readonly id: string;
  readonly name: string;
  readonly blockRefs: readonly string[];
  readonly restSecondsBetweenExercises: number;
  readonly restSecondsBetweenBlocks: number;
  readonly createdAt: string;
  readonly source: Source;
  readonly contentHash: ContentHash;
}

/** Live execution state of a workout, persisted so a reload resumes. */
export interface WorkoutRun {
  readonly id: string;
  readonly workoutId: string;
  readonly startedAt: string;
  readonly currentStepIndex: number;
  readonly completedStepIndices: readonly number[];
  readonly status: "running" | "paused" | "finished";
}

/** Exhaustiveness guard for discriminated-union switches. */
export function assertNever(x: never): never {
  throw new Error(`Unhandled variant: ${JSON.stringify(x)}`);
}
