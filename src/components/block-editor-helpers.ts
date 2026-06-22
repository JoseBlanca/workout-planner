// Pure helpers for the block editor (spec §4 defaults/overrides, §5, §7.3). The
// component holds form state and side effects (id generation, navigation) at the
// edge; these functions are pure so the assembly, validation, item operations and
// the device-edit-in-place vs seed-duplicate save logic are unit-tested directly.

import { blockHash } from "../domain/content-hash.ts";
import type { Block, BlockItem, ContentHash, Exercise, SetMetric } from "../domain/types.ts";

/** Sane fallback prescriptions for an exercise that carries no defaults (§4). */
export const DEFAULT_SETS = 3;
export const DEFAULT_REPS = 10;
export const DEFAULT_TIME_SECONDS = 30;
export const DEFAULT_REST_SECONDS = 30;

/** The block editor's form state. Items are already-structured `BlockItem`s. */
export interface BlockFormValues {
  readonly name: string;
  readonly items: readonly BlockItem[];
}

/** A blank form (create mode). */
export const EMPTY_BLOCK_FORM: BlockFormValues = { name: "", items: [] };

/**
 * Build a `BlockItem` for an exercise, PREFILLED from its defaults (spec §4:
 * defaults are a template, overridable on the block item). Falls back to sane
 * constants when the exercise has none. If the exercise's natural metric is time
 * but it carries no `defaultMetric`, a time metric is used; otherwise reps.
 */
export function defaultItemFor(exercise: Exercise): BlockItem {
  return {
    exerciseId: exercise.id,
    sets: exercise.defaultSets ?? DEFAULT_SETS,
    metric: exercise.defaultMetric ?? fallbackMetric(exercise),
    restSecondsBetweenSets: exercise.defaultRestSeconds ?? DEFAULT_REST_SECONDS,
  };
}

/** Pick a fallback metric: time when the exercise's natural metric is time. */
function fallbackMetric(exercise: Exercise): SetMetric {
  return exercise.metricKind === "time"
    ? { kind: "time", seconds: DEFAULT_TIME_SECONDS }
    : { kind: "reps", reps: DEFAULT_REPS };
}

/** Append an item to the list (pure: returns a new array). */
export function addItem(items: readonly BlockItem[], item: BlockItem): BlockItem[] {
  return [...items, item];
}

/** Remove the item at `index` (pure; out-of-bounds is a no-op copy). */
export function removeItem(items: readonly BlockItem[], index: number): BlockItem[] {
  return items.filter((_, i) => i !== index);
}

/**
 * Move the item at `from` to position `to` (pure). Both indices are clamped into
 * range, so "first up" and "last down" are no-ops rather than errors.
 */
export function reorderItem(items: readonly BlockItem[], from: number, to: number): BlockItem[] {
  const last = items.length - 1;
  const src = clamp(from, 0, last);
  const dst = clamp(to, 0, last);
  if (src === dst) {
    return [...items];
  }
  const next = [...items];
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

/** Result of validating the block form: a discriminated union. */
export type ValidationResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: string };

/**
 * True if the metric carries a usable value: a positive INTEGER count of reps, or
 * a positive integer number of seconds. Fractional reps/seconds are meaningless
 * here and would mis-drive the run expansion (M6), so they are rejected.
 */
function isValidMetric(metric: SetMetric): boolean {
  return metric.kind === "reps"
    ? Number.isInteger(metric.reps) && metric.reps >= 1
    : Number.isInteger(metric.seconds) && metric.seconds >= 1;
}

/**
 * Validate the block form: a non-blank name, at least one item, and each item with
 * an integer sets ≥ 1, a valid integer metric (reps ≥ 1 or seconds ≥ 1) and an
 * integer rest ≥ 0 (spec §5, §7.3). Counts and seconds must be whole numbers.
 */
export function validateBlock(form: BlockFormValues): ValidationResult {
  if (form.name.trim() === "") {
    return { ok: false, error: "Name is required." };
  }
  if (form.items.length === 0) {
    return { ok: false, error: "Add at least one exercise." };
  }
  for (const item of form.items) {
    if (!Number.isInteger(item.sets) || item.sets < 1) {
      return { ok: false, error: "Each item needs a whole number of sets (≥ 1)." };
    }
    if (!isValidMetric(item.metric)) {
      return { ok: false, error: "Each item needs whole reps ≥ 1 or whole seconds ≥ 1." };
    }
    if (!Number.isInteger(item.restSecondsBetweenSets) || item.restSecondsBetweenSets < 0) {
      return { ok: false, error: "Rest between sets must be a whole number of seconds (≥ 0)." };
    }
  }
  return { ok: true };
}

/**
 * Assemble a device `Block` from form values and an externally-supplied `id`.
 * PURE: the id is injected (never generated here) so identical content yields an
 * identical `contentHash` regardless of id — which lets identical blocks dedup via
 * the merge. The hash is recursive through the referenced exercises' content
 * hashes, passed in via `exerciseHashById` (an unresolved ref hashes deterministically
 * to the missing sentinel, see `blockHash`).
 */
export function buildBlock(
  form: BlockFormValues,
  id: string,
  exerciseHashById: ReadonlyMap<string, ContentHash> | ((id: string) => ContentHash | undefined),
): Block {
  const draft: Block = {
    id,
    name: form.name.trim(),
    items: form.items.map((item) => ({ ...item })),
    source: "device",
    contentHash: "" as ContentHash,
  };
  return { ...draft, contentHash: blockHash(draft, exerciseHashById) };
}

/** Prefill form values from an existing block (for view / edit / duplicate). */
export function formFromBlock(block: Block): BlockFormValues {
  return { name: block.name, items: block.items.map((item) => ({ ...item })) };
}

/** Where to navigate after saving, and whether a save is needed. */
export interface BlockSaveTarget {
  readonly targetId: string;
  readonly shouldPersist: boolean;
}

/**
 * Resolve the post-save target for a built device block.
 *
 * Editing semantics (spec §6.1): device blocks are MUTABLE — editing one (the
 * `editingId` it already carries) updates it in place under the SAME id, so
 * workouts referencing it by id see the change (M5). Create mode and
 * "Duplicate to edit" both build a NEW device block under a freshly-minted id.
 *
 * Dedup safety: blocks dedup by content hash on merge. If the built block is
 * byte-identical to one already in the merged catalog (a seed twin, or an
 * unedited duplicate) AND it is NOT the block being edited in place, persisting
 * would create a device duplicate the merge drops — leaving the minted id off a
 * dead page. So navigate to the surviving twin and skip persisting. When editing
 * a block in place, we always persist its own id even if the content is unchanged.
 */
export function resolveBlockSaveTarget(
  merged: readonly Block[],
  built: Block,
  editingId: string | null,
): BlockSaveTarget {
  if (editingId !== null && built.id === editingId) {
    return { targetId: built.id, shouldPersist: true };
  }
  const twin = merged.find((block) => block.contentHash === built.contentHash);
  return twin === undefined
    ? { targetId: built.id, shouldPersist: true }
    : { targetId: twin.id, shouldPersist: false };
}
