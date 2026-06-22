// Pure expansion of a Workout (with its blocks and exercises) into a flat list of
// run STEPS (spec §5, §5.1). The run state machine (`run.ts`) then advances an index
// over this list, which makes the whole run trivially unit-testable.
//
// Three rest levels are interleaved between consecutive SET steps:
//   - "set"      — `BlockItem.restSecondsBetweenSets`, between sets of one item
//   - "exercise" — `Workout.restSecondsBetweenExercises`, between items (exercises)
//   - "block"    — `Workout.restSecondsBetweenBlocks`, between blocks
//
// REST PRECEDENCE (decision): exactly ONE rest is inserted between two adjacent set
// steps, at the HIGHEST boundary level crossed (block > exercise > set). Moving from
// the last set of the last item of block A to the first set of block B crosses a
// block boundary, so a single between-blocks rest is inserted (NOT block + exercise).
//
// ZERO-DURATION rests are OMITTED entirely (no rest step when seconds === 0). A rest
// is therefore only emitted between two set steps that actually exist and whose
// configured duration is > 0; the first step never has a leading rest and the last
// step never has a trailing rest.
//
// MISSING REFERENCES (decision): a blockRef to an absent block, or a block item to an
// absent exercise, yields a clearly-marked MISSING set step (`missing: true`) rather
// than a crash or a silent skip. A missing block contributes a single missing set
// step (we cannot know its items). This keeps the run render-safe and lets the user
// skip past the gap.

import type { Block, Exercise, SetMetric, Workout } from "./types.ts";

/** The boundary level a rest sits at; the highest level crossed wins. */
export type RestLevel = "set" | "exercise" | "block";

/** A single SET to perform: reps to count, or a duration to time. */
export interface SetStep {
  readonly kind: "set";
  /** The exercise id this set came from (the *referenced* id, even if missing). */
  readonly exerciseId: string;
  /** Display name; a placeholder like "Missing exercise" when the ref is missing. */
  readonly exerciseName: string;
  /** Optional instructions (markdown), only when the exercise resolved. */
  readonly exerciseText?: string;
  /** Optional image, only when the exercise resolved. */
  readonly exerciseImage?: Exercise["image"];
  /** Reps or time prescription for this set. */
  readonly metric: SetMetric;
  /** 1-based index of this set within its item. */
  readonly setNumber: number;
  /** Total sets configured for this item. */
  readonly setCount: number;
  /** The owning block's display name (for context). */
  readonly blockName: string;
  /** True when the block or exercise reference could not be resolved. */
  readonly missing: boolean;
}

/** A rest countdown between two set steps. */
export interface RestStep {
  readonly kind: "rest";
  /** Rest duration in seconds (always > 0; zero-rests are omitted). */
  readonly seconds: number;
  /** Which boundary this rest sits at (highest crossed). */
  readonly level: RestLevel;
  /** A short label, e.g. "Rest". */
  readonly label: string;
  /** The name of the exercise that follows this rest (for the peek), if known. */
  readonly nextExerciseName?: string;
}

/** A run step: discriminated on `kind`. */
export type Step = SetStep | RestStep;

const MISSING_EXERCISE_NAME = "Missing exercise";
const MISSING_BLOCK_NAME = "Missing block";
const REST_LABEL = "Rest";
/** A neutral metric used only for missing references (render-safe placeholder). */
const PLACEHOLDER_METRIC: SetMetric = { kind: "reps", reps: 0 };

/**
 * An item flattened from a block, carrying the resolved exercise (or null) plus the
 * owning block name and a missing flag, so set/rest generation is a simple scan.
 */
interface FlatItem {
  readonly exerciseId: string;
  readonly exercise: Exercise | null;
  readonly sets: number;
  readonly metric: SetMetric;
  readonly restSecondsBetweenSets: number;
  readonly blockName: string;
  /** Index of the block this item belongs to, to detect block boundaries. */
  readonly blockIndex: number;
  /** True when the owning block ref was missing (synthetic single-set item). */
  readonly missingBlock: boolean;
}

/** Flatten the workout's block refs into a list of resolved items, in order. */
function flattenItems(
  workout: Workout,
  blocksById: ReadonlyMap<string, Block>,
  exercisesById: ReadonlyMap<string, Exercise>,
): FlatItem[] {
  const flat: FlatItem[] = [];
  workout.blockRefs.forEach((blockRef, blockIndex) => {
    const block = blocksById.get(blockRef);
    if (block === undefined) {
      // Missing block: one synthetic, clearly-marked set step.
      flat.push({
        exerciseId: blockRef,
        exercise: null,
        sets: 1,
        metric: PLACEHOLDER_METRIC,
        restSecondsBetweenSets: 0,
        blockName: MISSING_BLOCK_NAME,
        blockIndex,
        missingBlock: true,
      });
      return;
    }
    for (const item of block.items) {
      flat.push({
        exerciseId: item.exerciseId,
        exercise: exercisesById.get(item.exerciseId) ?? null,
        sets: item.sets,
        metric: item.metric,
        restSecondsBetweenSets: item.restSecondsBetweenSets,
        blockName: block.name,
        blockIndex,
        missingBlock: false,
      });
    }
  });
  return flat;
}

/** Build a SET step for set `setNumber` of a flattened item. */
function setStepOf(item: FlatItem, setNumber: number): SetStep {
  const exercise = item.exercise;
  const missing = item.missingBlock || exercise === null;
  const name = item.missingBlock ? MISSING_BLOCK_NAME : (exercise?.name ?? MISSING_EXERCISE_NAME);
  const base: SetStep = {
    kind: "set",
    exerciseId: item.exerciseId,
    exerciseName: name,
    metric: item.metric,
    setNumber,
    setCount: item.sets,
    blockName: item.blockName,
    missing,
  };
  if (exercise === null) {
    return base;
  }
  // exactOptionalPropertyTypes: only attach optional fields when present.
  return {
    ...base,
    ...(exercise.text !== undefined ? { exerciseText: exercise.text } : {}),
    ...(exercise.image !== undefined ? { exerciseImage: exercise.image } : {}),
  };
}

/**
 * The rest (if any) to insert between the previous flattened item's last set and the
 * next item's first set. The boundary level is the highest crossed: a different block
 * → "block", otherwise a different item → "exercise". (Within one item the caller
 * handles the "set" boundary directly.) Returns null when the resolved duration is 0.
 */
function restBetweenItems(workout: Workout, prev: FlatItem, next: FlatItem): RestStep | null {
  const crossesBlock = next.blockIndex !== prev.blockIndex;
  const level: RestLevel = crossesBlock ? "block" : "exercise";
  const seconds = crossesBlock
    ? workout.restSecondsBetweenBlocks
    : workout.restSecondsBetweenExercises;
  if (seconds <= 0) {
    return null;
  }
  const next0 = next.exercise;
  return {
    kind: "rest",
    seconds,
    level,
    label: REST_LABEL,
    ...(next0 !== null ? { nextExerciseName: next0.name } : {}),
  };
}

/** A between-sets rest within one item, or null when zero. */
function restBetweenSets(item: FlatItem): RestStep | null {
  if (item.restSecondsBetweenSets <= 0) {
    return null;
  }
  const next0 = item.exercise;
  return {
    kind: "rest",
    seconds: item.restSecondsBetweenSets,
    level: "set",
    label: REST_LABEL,
    ...(next0 !== null ? { nextExerciseName: next0.name } : {}),
  };
}

/**
 * Expand a workout into a flat, ordered list of run steps. Lookups are passed as
 * Maps (id → entity); pass the merged catalog's blocks/exercises. Pure: no I/O.
 */
export function expandWorkout(
  workout: Workout,
  blocksById: ReadonlyMap<string, Block>,
  exercisesById: ReadonlyMap<string, Exercise>,
): Step[] {
  // An item with no sets (malformed seed/import — the editor enforces sets >= 1)
  // contributes no set steps, so drop it entirely; otherwise it would inject an
  // orphan boundary rest (a leading/trailing/dangling rest) around nothing.
  const items = flattenItems(workout, blocksById, exercisesById).filter((item) => item.sets >= 1);
  const steps: Step[] = [];

  items.forEach((item, itemIndex) => {
    if (itemIndex > 0) {
      const prev = items[itemIndex - 1];
      if (prev !== undefined) {
        const rest = restBetweenItems(workout, prev, item);
        if (rest !== null) {
          steps.push(rest);
        }
      }
    }
    const betweenSets = restBetweenSets(item);
    for (let setNumber = 1; setNumber <= item.sets; setNumber += 1) {
      if (setNumber > 1 && betweenSets !== null) {
        steps.push(betweenSets);
      }
      steps.push(setStepOf(item, setNumber));
    }
  });

  return steps;
}
