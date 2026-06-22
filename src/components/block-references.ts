// Pure reference-checks for removal safety (spec §7.1). Removing an entity still
// referenced elsewhere should warn and list what would be affected; the reference
// then becomes a clearly-marked "missing" placeholder in the editor rather than
// silently breaking the run.
//
// - `blocksReferencing`: device-exercise removal — which blocks (any source) use it?
// - `workoutsReferencing`: device-block removal — which workouts (any source) use it?

import type { Block, Workout } from "../domain/types.ts";

/**
 * Every block (any source) that references `exerciseId` in at least one item.
 * Each block appears at most once even if it references the exercise repeatedly.
 * Order follows the input list.
 */
export function blocksReferencing(exerciseId: string, blocks: readonly Block[]): Block[] {
  return blocks.filter((block) => block.items.some((item) => item.exerciseId === exerciseId));
}

/**
 * Every workout (any source) that references `blockId` in its blockRefs. Each
 * workout appears at most once even if it references the block repeatedly. Order
 * follows the input list. Used to guard device-block removal (reference semantics:
 * a removed block becomes a missing-ref placeholder in any workout that used it).
 */
export function workoutsReferencing(blockId: string, workouts: readonly Workout[]): Workout[] {
  return workouts.filter((workout) => workout.blockRefs.includes(blockId));
}
