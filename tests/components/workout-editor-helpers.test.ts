// Tests for the pure workout-editor helpers (spec §5, §6.1, §7.4, §10[Q4]). The
// component holds form state and side effects (id generation, createdAt timestamp,
// navigation) at the edge; these functions are pure so assembly, validation,
// blockRef operations and the device-edit-in-place vs seed-duplicate save logic are
// unit-tested directly. The key invariants under test: createdAt is metadata and is
// EXCLUDED from the content hash (two workouts differing only by createdAt dedup);
// the hash is recursive through the referenced blocks' content hashes (reference
// semantics — a changed child block hash changes the workout hash).

import { describe, expect, it } from "vitest";
import {
  addBlockRef,
  buildWorkout,
  EMPTY_WORKOUT_FORM,
  formFromWorkout,
  removeBlockRef,
  reorderBlockRef,
  resolveWorkoutSaveTarget,
  validateWorkout,
  type WorkoutFormValues,
} from "../../src/components/workout-editor-helpers.ts";
import { workoutHash } from "../../src/domain/content-hash.ts";
import type { ContentHash, Workout } from "../../src/domain/types.ts";

const CREATED_AT = "2026-01-01T00:00:00.000Z";

/** Hash lookup mirroring how the component builds it: block id -> block content hash. */
function hashLookup(entries: Readonly<Record<string, string>>): Map<string, ContentHash> {
  return new Map(Object.entries(entries).map(([id, hash]) => [id, hash as ContentHash]));
}

const LOOKUP = hashLookup({ "blk-a": "ha", "blk-b": "hb", "blk-c": "hc" });

function form(over: Partial<WorkoutFormValues> = {}): WorkoutFormValues {
  return {
    name: "Leg Day",
    blockRefs: ["blk-a", "blk-b"],
    restSecondsBetweenExercises: 30,
    restSecondsBetweenBlocks: 60,
    ...over,
  };
}

describe("addBlockRef / removeBlockRef", () => {
  it("appends a blockRef to the list (pure)", () => {
    const refs = ["a"];
    const next = addBlockRef(refs, "b");
    expect(next).toEqual(["a", "b"]);
    expect(refs).toEqual(["a"]); // original untouched
  });

  it("removes the blockRef at the given index", () => {
    expect(removeBlockRef(["a", "b", "c"], 1)).toEqual(["a", "c"]);
  });

  it("removeBlockRef out of bounds is a no-op copy", () => {
    const refs = ["a"];
    expect(removeBlockRef(refs, 5)).toEqual(["a"]);
  });

  it("allows the same block id more than once (a workout may repeat a block)", () => {
    expect(addBlockRef(["a"], "a")).toEqual(["a", "a"]);
  });
});

describe("reorderBlockRef", () => {
  const refs = ["a", "b", "c"];

  it("moves a middle ref up", () => {
    expect(reorderBlockRef(refs, 1, 0)).toEqual(["b", "a", "c"]);
  });

  it("moves a middle ref down", () => {
    expect(reorderBlockRef(refs, 1, 2)).toEqual(["a", "c", "b"]);
  });

  it("first-up is a no-op (from clamps at 0)", () => {
    expect(reorderBlockRef(refs, 0, -1)).toEqual(["a", "b", "c"]);
  });

  it("last-down is a no-op (to clamps at end)", () => {
    expect(reorderBlockRef(refs, 2, 3)).toEqual(["a", "b", "c"]);
  });

  it("preserves all refs (no loss, no duplication)", () => {
    const moved = reorderBlockRef(refs, 0, 2);
    expect([...moved].sort()).toEqual(["a", "b", "c"]);
    expect(moved).toHaveLength(3);
  });

  it("is pure: the input is not mutated", () => {
    reorderBlockRef(refs, 0, 2);
    expect(refs).toEqual(["a", "b", "c"]);
  });

  it("empty list is a no-op copy", () => {
    expect(reorderBlockRef([], 0, 1)).toEqual([]);
  });
});

describe("validateWorkout", () => {
  it("accepts a named workout with one block and integer rests", () => {
    expect(validateWorkout(form({ blockRefs: ["blk-a"] }))).toEqual({ ok: true });
  });

  it("rejects a blank name", () => {
    expect(validateWorkout(form({ name: "   " })).ok).toBe(false);
  });

  it("rejects an empty blockRefs list", () => {
    expect(validateWorkout(form({ blockRefs: [] })).ok).toBe(false);
  });

  it("accepts zero rests", () => {
    expect(
      validateWorkout(form({ restSecondsBetweenExercises: 0, restSecondsBetweenBlocks: 0 })).ok,
    ).toBe(true);
  });

  it("rejects negative rest between exercises", () => {
    expect(validateWorkout(form({ restSecondsBetweenExercises: -1 })).ok).toBe(false);
  });

  it("rejects negative rest between blocks", () => {
    expect(validateWorkout(form({ restSecondsBetweenBlocks: -5 })).ok).toBe(false);
  });

  it("rejects non-integer rest between exercises", () => {
    expect(validateWorkout(form({ restSecondsBetweenExercises: 15.5 })).ok).toBe(false);
  });

  it("rejects non-integer rest between blocks", () => {
    expect(validateWorkout(form({ restSecondsBetweenBlocks: 30.5 })).ok).toBe(false);
  });
});

describe("buildWorkout", () => {
  it("assembles a device workout with a trimmed name, injected id and createdAt", () => {
    const workout = buildWorkout(form({ name: "  Leg Day  " }), "wk-1", LOOKUP, CREATED_AT);
    expect(workout.id).toBe("wk-1");
    expect(workout.name).toBe("Leg Day");
    expect(workout.source).toBe("device");
    expect(workout.createdAt).toBe(CREATED_AT);
    expect(workout.blockRefs).toEqual(["blk-a", "blk-b"]);
  });

  it("computes a contentHash consistent with workoutHash over the block hashes", () => {
    const workout = buildWorkout(form(), "wk-1", LOOKUP, CREATED_AT);
    const expected = workoutHash({ ...workout, contentHash: "x" as ContentHash }, LOOKUP);
    expect(workout.contentHash).toBe(expected);
  });

  it("is pure: identical content with different ids share one hash (dedup)", () => {
    const a = buildWorkout(form(), "id-a", LOOKUP, CREATED_AT);
    const b = buildWorkout(form(), "id-b", LOOKUP, CREATED_AT);
    expect(a.id).not.toBe(b.id);
    expect(a.contentHash).toBe(b.contentHash);
  });

  it("EXCLUDES createdAt from the content hash (two workouts differing only by createdAt dedup)", () => {
    const early = buildWorkout(form(), "wk-1", LOOKUP, "2026-01-01T00:00:00.000Z");
    const late = buildWorkout(form(), "wk-2", LOOKUP, "2026-12-31T23:59:59.000Z");
    expect(early.createdAt).not.toBe(late.createdAt);
    expect(early.contentHash).toBe(late.contentHash);
  });

  it("recomputes the hash on edit (changed rest -> different hash)", () => {
    const original = buildWorkout(form(), "wk-1", LOOKUP, CREATED_AT);
    const edited = buildWorkout(form({ restSecondsBetweenBlocks: 90 }), "wk-1", LOOKUP, CREATED_AT);
    expect(edited.id).toBe(original.id);
    expect(edited.contentHash).not.toBe(original.contentHash);
  });

  it("reference semantics: a changed child block hash changes the workout hash (same blockRefs)", () => {
    // Reference by id: the workout's blockRefs are unchanged, but the block they
    // point at has been edited (its content hash differs). Re-hashing the workout
    // against the updated block-hash lookup must yield a different workout hash.
    const before = buildWorkout(form(), "wk-1", LOOKUP, CREATED_AT);
    const after = buildWorkout(
      form(),
      "wk-1",
      hashLookup({ "blk-a": "ha-EDITED", "blk-b": "hb", "blk-c": "hc" }),
      CREATED_AT,
    );
    expect(after.blockRefs).toEqual(before.blockRefs);
    expect(after.contentHash).not.toBe(before.contentHash);
  });

  it("a missing blockRef hashes deterministically (no crash) and differs from a resolved one", () => {
    const resolved = buildWorkout(form({ blockRefs: ["blk-a"] }), "wk-1", LOOKUP, CREATED_AT);
    const missing = buildWorkout(form({ blockRefs: ["ghost"] }), "wk-2", LOOKUP, CREATED_AT);
    expect(missing.contentHash).not.toBe(resolved.contentHash);
    // deterministic: same missing ref hashes the same
    const missingAgain = buildWorkout(form({ blockRefs: ["ghost"] }), "wk-3", LOOKUP, CREATED_AT);
    expect(missing.contentHash).toBe(missingAgain.contentHash);
  });
});

describe("formFromWorkout", () => {
  it("prefills form values from an existing workout", () => {
    const workout: Workout = {
      id: "wk-1",
      name: "Leg Day",
      blockRefs: ["blk-a", "blk-b"],
      restSecondsBetweenExercises: 30,
      restSecondsBetweenBlocks: 60,
      createdAt: CREATED_AT,
      source: "device",
      contentHash: "x" as ContentHash,
    };
    expect(formFromWorkout(workout)).toEqual({
      name: "Leg Day",
      blockRefs: ["blk-a", "blk-b"],
      restSecondsBetweenExercises: 30,
      restSecondsBetweenBlocks: 60,
    });
  });

  it("copies blockRefs (pure: editing the form does not mutate the workout)", () => {
    const workout: Workout = {
      id: "wk-1",
      name: "X",
      blockRefs: ["blk-a"],
      restSecondsBetweenExercises: 0,
      restSecondsBetweenBlocks: 0,
      createdAt: CREATED_AT,
      source: "device",
      contentHash: "x" as ContentHash,
    };
    const f = formFromWorkout(workout);
    expect(f.blockRefs).not.toBe(workout.blockRefs);
  });
});

describe("resolveWorkoutSaveTarget", () => {
  it("editing a device workout in place persists its own id (even if a twin exists)", () => {
    const built = buildWorkout(form(), "wk-1", LOOKUP, CREATED_AT);
    const twin: Workout = { ...built, id: "other" };
    expect(resolveWorkoutSaveTarget([twin], built, "wk-1")).toEqual({
      targetId: "wk-1",
      shouldPersist: true,
    });
  });

  it("create mode with no twin: persists under the new id", () => {
    const built = buildWorkout(form(), "new-uuid", LOOKUP, CREATED_AT);
    expect(resolveWorkoutSaveTarget([], built, null)).toEqual({
      targetId: "new-uuid",
      shouldPersist: true,
    });
  });

  it("create / duplicate matching a seed twin: navigates to the twin, skips persisting", () => {
    const built = buildWorkout(form(), "new-uuid", LOOKUP, CREATED_AT);
    const seedTwin: Workout = { ...built, id: "seed-workout", source: "seed" };
    expect(resolveWorkoutSaveTarget([seedTwin], built, null)).toEqual({
      targetId: "seed-workout",
      shouldPersist: false,
    });
  });
});

describe("EMPTY_WORKOUT_FORM", () => {
  it("is a blank create-mode form with zero rests", () => {
    expect(EMPTY_WORKOUT_FORM.name).toBe("");
    expect(EMPTY_WORKOUT_FORM.blockRefs).toEqual([]);
    expect(EMPTY_WORKOUT_FORM.restSecondsBetweenExercises).toBe(0);
    expect(EMPTY_WORKOUT_FORM.restSecondsBetweenBlocks).toBe(0);
  });
});
