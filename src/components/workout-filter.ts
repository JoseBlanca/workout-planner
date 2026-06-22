// Pure filtering for the workout catalog (spec §7.1). Kept out of the component so
// the search logic is unit-tested directly. Workouts have no tags, so search is by
// name; an optional block-name resolver also lets a query match a workout by a
// referenced block's name. Mirrors `block-filter.ts`.

import type { Workout } from "../domain/types.ts";

/** Resolve a block id to its display name, or `undefined` if unknown. */
export type BlockNameResolver = (blockId: string) => string | undefined;

/** True if any of the workout's blockRefs resolves to a block name that matches. */
function matchesByBlock(workout: Workout, needle: string, nameOf: BlockNameResolver): boolean {
  return workout.blockRefs.some((id) => nameOf(id)?.toLowerCase().includes(needle) ?? false);
}

/**
 * Filter workouts by a free-text `query`, matched case-insensitively against the
 * workout name and — when `nameOf` is supplied — any referenced block's name. An
 * empty/whitespace query returns the whole list unchanged (order preserved).
 */
export function filterWorkouts(
  list: readonly Workout[],
  query: string,
  nameOf?: BlockNameResolver,
): Workout[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") {
    return [...list];
  }
  return list.filter((workout) => {
    if (workout.name.toLowerCase().includes(needle)) {
      return true;
    }
    return nameOf !== undefined && matchesByBlock(workout, needle, nameOf);
  });
}
