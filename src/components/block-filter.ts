// Pure filtering for the block catalog (spec §7.1). Kept out of the component so
// the search logic is unit-tested directly. Blocks have no tags (see the type), so
// search is by name; an optional exercise-name resolver also lets a query match a
// block by a contained exercise's name.

import type { Block } from "../domain/types.ts";

/** Resolve an exercise id to its display name, or `undefined` if unknown. */
export type ExerciseNameResolver = (exerciseId: string) => string | undefined;

/** True if any of the block's items references an exercise whose name matches. */
function matchesByExercise(block: Block, needle: string, nameOf: ExerciseNameResolver): boolean {
  return block.items.some(
    (item) => nameOf(item.exerciseId)?.toLowerCase().includes(needle) ?? false,
  );
}

/**
 * Filter blocks by a free-text `query`, matched case-insensitively against the
 * block name and — when `nameOf` is supplied — any contained exercise's name. An
 * empty/whitespace query returns the whole list unchanged (order preserved).
 */
export function filterBlocks(
  list: readonly Block[],
  query: string,
  nameOf?: ExerciseNameResolver,
): Block[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") {
    return [...list];
  }
  return list.filter((block) => {
    if (block.name.toLowerCase().includes(needle)) {
      return true;
    }
    return nameOf !== undefined && matchesByExercise(block, needle, nameOf);
  });
}
