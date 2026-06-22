// Tests for the pure exercise list filtering helpers (spec §7.1): search by name /
// tag / text snippet, plus the tag-collection helper for the filter dropdown.

import { describe, expect, it } from "vitest";
import { allTags, filterExercises } from "../../src/components/exercise-filter.ts";
import type { Exercise } from "../../src/domain/types.ts";

function ex(over: Partial<Exercise>): Exercise {
  return {
    id: "x",
    name: "X",
    source: "device",
    contentHash: "h" as Exercise["contentHash"],
    ...over,
  };
}

const list: readonly Exercise[] = [
  ex({ id: "push-up", name: "Push-up", tags: ["chest"], text: "Lower your chest." }),
  ex({ id: "plank", name: "Plank", tags: ["core", "isometric"], text: "Hold steady." }),
  ex({ id: "squat", name: "Bodyweight Squat", tags: ["legs"], text: "Sit hips back." }),
];

describe("filterExercises", () => {
  it("returns all for an empty query and no tag", () => {
    expect(filterExercises(list, "", null)).toHaveLength(3);
  });

  it("matches by name, case-insensitively", () => {
    const result = filterExercises(list, "PUSH", null);
    expect(result.map((e) => e.id)).toEqual(["push-up"]);
  });

  it("matches by a tag substring in the query", () => {
    const result = filterExercises(list, "core", null);
    expect(result.map((e) => e.id)).toEqual(["plank"]);
  });

  it("matches by a text snippet", () => {
    const result = filterExercises(list, "hips", null);
    expect(result.map((e) => e.id)).toEqual(["squat"]);
  });

  it("returns [] when nothing matches", () => {
    expect(filterExercises(list, "zzzzz", null)).toEqual([]);
  });

  it("filters by an exact tag selection", () => {
    const result = filterExercises(list, "", "core");
    expect(result.map((e) => e.id)).toEqual(["plank"]);
  });

  it("combines a tag filter with a text query (AND)", () => {
    const result = filterExercises(list, "hold", "core");
    expect(result.map((e) => e.id)).toEqual(["plank"]);
    expect(filterExercises(list, "push", "core")).toEqual([]);
  });

  it("trims surrounding whitespace in the query", () => {
    expect(filterExercises(list, "  plank  ", null).map((e) => e.id)).toEqual(["plank"]);
  });

  it("tolerates exercises with no tags or text", () => {
    const sparse = [ex({ id: "bare", name: "Bare" })];
    expect(filterExercises(sparse, "bare", null).map((e) => e.id)).toEqual(["bare"]);
    expect(filterExercises(sparse, "missing", null)).toEqual([]);
  });
});

describe("allTags", () => {
  it("collects a sorted, de-duplicated tag set across the list", () => {
    expect(allTags(list)).toEqual(["chest", "core", "isometric", "legs"]);
  });

  it("returns [] when no exercise has tags", () => {
    expect(allTags([ex({ id: "a", name: "A" })])).toEqual([]);
  });
});
