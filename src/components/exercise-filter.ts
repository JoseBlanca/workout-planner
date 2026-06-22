// Pure filtering helpers for the exercise catalog (spec §7.1). Kept out of the
// component so the search/tag logic is unit-tested directly.

import type { Exercise } from "../domain/types.ts";

/** True if `query` (already lower-cased) matches the exercise's name/tags/text. */
function matchesQuery(exercise: Exercise, query: string): boolean {
  if (query === "") {
    return true;
  }
  if (exercise.name.toLowerCase().includes(query)) {
    return true;
  }
  if (exercise.tags?.some((tag) => tag.toLowerCase().includes(query))) {
    return true;
  }
  return exercise.text?.toLowerCase().includes(query) ?? false;
}

/**
 * Filter exercises by a free-text `query` (matched, case-insensitively, against
 * name, any tag, or a text snippet) AND an optional exact `tag` selection. An
 * empty query and a `null` tag return the whole list unchanged (order preserved).
 */
export function filterExercises(
  list: readonly Exercise[],
  query: string,
  tag: string | null,
): Exercise[] {
  const needle = query.trim().toLowerCase();
  return list.filter((exercise) => {
    if (tag !== null && !(exercise.tags?.includes(tag) ?? false)) {
      return false;
    }
    return matchesQuery(exercise, needle);
  });
}

/** The sorted, de-duplicated set of all tags used across the list. */
export function allTags(list: readonly Exercise[]): string[] {
  const tags = new Set<string>();
  for (const exercise of list) {
    for (const tag of exercise.tags ?? []) {
      tags.add(tag);
    }
  }
  return Array.from(tags).sort();
}
