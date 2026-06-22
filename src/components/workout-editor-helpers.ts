// Pure helpers for the workout editor (spec §5, §6.1, §7.4, §10[Q4]). The component
// holds form state and side effects (id generation, the createdAt timestamp,
// navigation) at the edge; these functions are pure so the assembly, validation,
// blockRef operations and the device-edit-in-place vs seed-duplicate save logic are
// unit-tested directly. Mirrors `block-editor-helpers.ts`.
//
// Reference semantics (§10[Q4], RESOLVED): a workout REFERENCES its blocks by id.
// The workout's content hash is recursive through the referenced blocks' content
// hashes (passed in via `blockHashById`), so editing a block — which changes its
// content hash — changes the recomputed hash of every workout that uses it. The
// blockRefs themselves are unchanged: identity flows through the lookup.
//
// createdAt is METADATA, not content (§6.1 hash design): it is injected (never
// generated here, for purity) and is NOT part of the content hash, so two workouts
// that differ only by createdAt hash equally and dedup.

import { workoutHash } from "../domain/content-hash.ts";
import type { ContentHash, Workout } from "../domain/types.ts";

/** The workout editor's form state (content fields only; id/createdAt injected). */
export interface WorkoutFormValues {
  readonly name: string;
  readonly blockRefs: readonly string[];
  readonly restSecondsBetweenExercises: number;
  readonly restSecondsBetweenBlocks: number;
}

/** A blank form (create mode): no blocks, zero rests. */
export const EMPTY_WORKOUT_FORM: WorkoutFormValues = {
  name: "",
  blockRefs: [],
  restSecondsBetweenExercises: 0,
  restSecondsBetweenBlocks: 0,
};

/** Lookup from block id to that block's content hash (or undefined if unknown). */
type BlockHashById = ReadonlyMap<string, ContentHash> | ((id: string) => ContentHash | undefined);

/** Append a blockRef to the list (pure). A workout may legitimately repeat a block. */
export function addBlockRef(refs: readonly string[], blockId: string): string[] {
  return [...refs, blockId];
}

/** Remove the blockRef at `index` (pure; out-of-bounds is a no-op copy). */
export function removeBlockRef(refs: readonly string[], index: number): string[] {
  return refs.filter((_, i) => i !== index);
}

/**
 * Move the blockRef at `from` to position `to` (pure). Both indices are clamped
 * into range, so "first up" and "last down" are no-ops rather than errors. All
 * refs are preserved (no loss, no duplication).
 */
export function reorderBlockRef(refs: readonly string[], from: number, to: number): string[] {
  const last = refs.length - 1;
  const src = clamp(from, 0, last);
  const dst = clamp(to, 0, last);
  if (src === dst) {
    return [...refs];
  }
  const next = [...refs];
  const moved = next[src];
  if (moved === undefined) {
    return next; // empty list: nothing to move (respects noUncheckedIndexedAccess)
  }
  next.splice(src, 1);
  next.splice(dst, 0, moved);
  return next;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Result of validating the workout form: a discriminated union. */
export type ValidationResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: string };

/**
 * Validate the workout form: a non-blank name, at least one block, and both rest
 * times whole numbers ≥ 0 (spec §5, §7.4). Fractional rests are meaningless here and
 * would mis-drive the run expansion (M6), so they are rejected.
 */
export function validateWorkout(form: WorkoutFormValues): ValidationResult {
  if (form.name.trim() === "") {
    return { ok: false, error: "Name is required." };
  }
  if (form.blockRefs.length === 0) {
    return { ok: false, error: "Add at least one block." };
  }
  if (!isWholeRest(form.restSecondsBetweenExercises)) {
    return { ok: false, error: "Rest between exercises must be a whole number of seconds (≥ 0)." };
  }
  if (!isWholeRest(form.restSecondsBetweenBlocks)) {
    return { ok: false, error: "Rest between blocks must be a whole number of seconds (≥ 0)." };
  }
  return { ok: true };
}

function isWholeRest(value: number): boolean {
  return Number.isInteger(value) && value >= 0;
}

/**
 * Assemble a device `Workout` from form values, an externally-supplied `id`, the
 * block-hash lookup, and an externally-supplied `createdAt`.
 *
 * PURE: both `id` and `createdAt` are injected (never generated here). The id is
 * injected so identical content yields an identical `contentHash` regardless of id
 * (lets identical workouts dedup via the merge). `createdAt` is injected AND excluded
 * from the hash, so two workouts differing only by their timestamp still dedup.
 *
 * The hash is recursive through the referenced blocks' content hashes (reference
 * semantics, §10[Q4]): an unresolved blockRef hashes deterministically to the
 * missing sentinel (see `workoutHash`).
 */
export function buildWorkout(
  form: WorkoutFormValues,
  id: string,
  blockHashById: BlockHashById,
  createdAt: string,
): Workout {
  const draft: Workout = {
    id,
    name: form.name.trim(),
    blockRefs: [...form.blockRefs],
    restSecondsBetweenExercises: form.restSecondsBetweenExercises,
    restSecondsBetweenBlocks: form.restSecondsBetweenBlocks,
    createdAt,
    source: "device",
    contentHash: "" as ContentHash,
  };
  return { ...draft, contentHash: workoutHash(draft, blockHashById) };
}

/** Prefill form values from an existing workout (for view / edit / duplicate). */
export function formFromWorkout(workout: Workout): WorkoutFormValues {
  return {
    name: workout.name,
    blockRefs: [...workout.blockRefs],
    restSecondsBetweenExercises: workout.restSecondsBetweenExercises,
    restSecondsBetweenBlocks: workout.restSecondsBetweenBlocks,
  };
}

/** Where to navigate after saving, and whether a save is needed. */
export interface WorkoutSaveTarget {
  readonly targetId: string;
  readonly shouldPersist: boolean;
}

/**
 * Resolve the post-save target for a built device workout.
 *
 * Editing semantics (spec §6.1): device workouts are MUTABLE — editing one (the
 * `editingId` it already carries) updates it in place under the SAME id, so its
 * recomputed hash reflects any block edits (reference semantics). Create mode and
 * "Duplicate to edit" both build a NEW device workout under a freshly-minted id.
 *
 * Dedup safety: workouts dedup by content hash on merge. If the built workout is
 * content-identical to one already in the merged catalog (a seed twin, or an
 * unedited duplicate) AND it is NOT the workout being edited in place, persisting
 * would create a device duplicate the merge drops — leaving the minted id off a dead
 * page. So navigate to the surviving twin and skip persisting. When editing in
 * place we always persist its own id even if the content is unchanged.
 */
export function resolveWorkoutSaveTarget(
  merged: readonly Workout[],
  built: Workout,
  editingId: string | null,
): WorkoutSaveTarget {
  if (editingId !== null && built.id === editingId) {
    return { targetId: built.id, shouldPersist: true };
  }
  const twin = merged.find((workout) => workout.contentHash === built.contentHash);
  return twin === undefined
    ? { targetId: built.id, shouldPersist: true }
    : { targetId: twin.id, shouldPersist: false };
}
