// Tests for seed catalog assembly (spec §6, §6.1, §7.1). Pure logic only:
// `buildCatalog` merges a seed + device catalog and normalizes hashes, and
// `parseSeedExercises` turns raw fetched JSON into validated seed Exercises with
// recomputed contentHashes. The async `loadSeed` fetch wrapper is verified
// manually (boundary), but its parsing core is tested here.

import { describe, expect, it } from "vitest";
import {
  buildCatalog,
  parseSeedBlocks,
  parseSeedExercises,
  parseSeedWorkouts,
} from "../../src/data/seed.ts";
import { exerciseHash } from "../../src/domain/content-hash.ts";
import type { Catalog } from "../../src/domain/merge.ts";
import type { Exercise } from "../../src/domain/types.ts";
import { first } from "../helpers.ts";

const EMPTY: Catalog = { exercises: [], blocks: [], workouts: [] };

function seedExercise(over: Partial<Exercise> = {}): Exercise {
  const base: Exercise = {
    id: "push-up",
    name: "Push-up",
    source: "seed",
    contentHash: "stale" as Exercise["contentHash"],
    ...over,
  };
  // normalize the hash to a real one so equality compares meaningfully
  return { ...base, contentHash: exerciseHash(base) };
}

describe("buildCatalog", () => {
  it("seed + empty device => the seed catalog", () => {
    const seed: Catalog = { ...EMPTY, exercises: [seedExercise()] };
    const result = buildCatalog(seed, EMPTY);
    expect(result.exercises).toHaveLength(1);
    expect(first(result.exercises).name).toBe("Push-up");
    expect(first(result.exercises).source).toBe("seed");
  });

  it("normalizes a stale seed contentHash to the true hash", () => {
    const exercise = seedExercise();
    const stale: Exercise = { ...exercise, contentHash: "WRONG" as Exercise["contentHash"] };
    const seed: Catalog = { ...EMPTY, exercises: [stale] };
    const result = buildCatalog(seed, EMPTY);
    expect(first(result.exercises).contentHash).toBe(exerciseHash(exercise));
  });

  it("dedups a device exercise identical in content to a seed one", () => {
    const seed: Catalog = { ...EMPTY, exercises: [seedExercise()] };
    const device: Catalog = {
      ...EMPTY,
      exercises: [seedExercise({ id: "dev-1", source: "device" })],
    };
    const result = buildCatalog(seed, device);
    expect(result.exercises).toHaveLength(1);
    // seed wins (it is merged first)
    expect(first(result.exercises).source).toBe("seed");
  });

  it("keeps a device-only exercise that differs in content", () => {
    const seed: Catalog = { ...EMPTY, exercises: [seedExercise()] };
    const device: Catalog = {
      ...EMPTY,
      exercises: [seedExercise({ id: "dev-1", name: "Plank", source: "device" })],
    };
    const result = buildCatalog(seed, device);
    expect(result.exercises).toHaveLength(2);
    const names = result.exercises.map((e) => e.name).sort();
    expect(names).toEqual(["Plank", "Push-up"]);
  });
});

describe("parseSeedExercises", () => {
  it("parses a well-formed array, stamping source=seed and a fresh hash", () => {
    const raw = [
      { id: "plank", name: "Plank", metricKind: "time", text: "Hold." },
      { id: "push-up", name: "Push-up", metricKind: "reps" },
    ];
    const parsed = parseSeedExercises(raw);
    expect(parsed).toHaveLength(2);
    const plank = first(parsed);
    expect(plank.source).toBe("seed");
    expect(plank.id).toBe("plank");
    expect(plank.contentHash).toBe(
      exerciseHash({ ...plank, contentHash: "x" as Exercise["contentHash"] }),
    );
  });

  it("returns [] for non-array input (never throws)", () => {
    expect(parseSeedExercises({ not: "an array" })).toEqual([]);
    expect(parseSeedExercises(null)).toEqual([]);
    expect(parseSeedExercises("nope")).toEqual([]);
  });

  it("skips malformed entries (missing name / not an object)", () => {
    const raw = [
      { id: "ok", name: "Good" },
      { id: "bad-no-name" },
      42,
      null,
      { id: "bad-empty-name", name: "" },
    ];
    const parsed = parseSeedExercises(raw);
    expect(parsed.map((e) => e.name)).toEqual(["Good"]);
  });

  // moved below: parseSeedBlocks tests appended at end of file

  it("carries optional fields through and ignores unknown ones", () => {
    const raw = [
      {
        id: "plank",
        name: "Plank",
        text: "Hold steady.",
        image: { kind: "repo", path: "exercises/images/plank.svg" },
        metricKind: "time",
        defaultMetric: { kind: "time", seconds: 30 },
        defaultSets: 3,
        defaultRestSeconds: 30,
        tags: ["core", "isometric"],
        bogus: "ignored",
      },
    ];
    const plank = first(parseSeedExercises(raw));
    expect(plank.text).toBe("Hold steady.");
    expect(plank.image).toEqual({ kind: "repo", path: "exercises/images/plank.svg" });
    expect(plank.metricKind).toBe("time");
    expect(plank.defaultMetric).toEqual({ kind: "time", seconds: 30 });
    expect(plank.defaultSets).toBe(3);
    expect(plank.tags).toEqual(["core", "isometric"]);
  });
});

describe("parseSeedBlocks", () => {
  it("parses a well-formed block, stamping source=seed (hash normalized on merge)", () => {
    const raw = [
      {
        id: "starter",
        name: "Starter Circuit",
        items: [
          {
            exerciseId: "push-up",
            sets: 3,
            metric: { kind: "reps", reps: 12 },
            restSecondsBetweenSets: 60,
          },
        ],
      },
    ];
    const parsed = parseSeedBlocks(raw);
    expect(parsed).toHaveLength(1);
    const block = first(parsed);
    expect(block.id).toBe("starter");
    expect(block.name).toBe("Starter Circuit");
    expect(block.source).toBe("seed");
    expect(block.items).toHaveLength(1);
    expect(first(block.items).metric).toEqual({ kind: "reps", reps: 12 });
  });

  it("returns [] for non-array input (never throws)", () => {
    expect(parseSeedBlocks({ not: "array" })).toEqual([]);
    expect(parseSeedBlocks(null)).toEqual([]);
    expect(parseSeedBlocks("nope")).toEqual([]);
  });

  it("skips malformed entries (missing name / id / no items)", () => {
    const raw = [
      {
        id: "ok",
        name: "Good",
        items: [
          {
            exerciseId: "push-up",
            sets: 3,
            metric: { kind: "reps", reps: 10 },
            restSecondsBetweenSets: 30,
          },
        ],
      },
      { id: "no-name", items: [] },
      { name: "no-id" },
      { id: "empty-items", name: "Empty", items: [] },
      42,
      null,
    ];
    expect(parseSeedBlocks(raw).map((b) => b.name)).toEqual(["Good"]);
  });

  it("skips items with a malformed metric", () => {
    const raw = [
      {
        id: "mixed",
        name: "Mixed",
        items: [
          {
            exerciseId: "a",
            sets: 3,
            metric: { kind: "reps", reps: 10 },
            restSecondsBetweenSets: 30,
          },
          { exerciseId: "b", sets: 3, metric: { kind: "bogus" }, restSecondsBetweenSets: 30 },
        ],
      },
    ];
    const block = first(parseSeedBlocks(raw));
    expect(block.items.map((i) => i.exerciseId)).toEqual(["a"]);
  });

  it("drops a block whose every item is malformed (no valid items left)", () => {
    const raw = [
      {
        id: "all-bad",
        name: "All bad",
        items: [{ exerciseId: "a", sets: 0, metric: { kind: "bogus" } }],
      },
    ];
    expect(parseSeedBlocks(raw)).toEqual([]);
  });
});

describe("buildCatalog with seed blocks", () => {
  it("normalizes a seed block's hash against the merged exercise hashes", () => {
    const ex = parseSeedExercises([{ id: "push-up", name: "Push-up", metricKind: "reps" }]);
    const blocks = parseSeedBlocks([
      {
        id: "starter",
        name: "Starter",
        items: [
          {
            exerciseId: "push-up",
            sets: 3,
            metric: { kind: "reps", reps: 10 },
            restSecondsBetweenSets: 30,
          },
        ],
      },
    ]);
    const seed: Catalog = { exercises: ex, blocks, workouts: [] };
    const merged = buildCatalog(seed, { exercises: [], blocks: [], workouts: [] });
    expect(merged.blocks).toHaveLength(1);
    const block = first(merged.blocks);
    // a real, non-empty cyrb53 hash (not the placeholder/sentinel)
    expect(block.contentHash).not.toBe("");
    expect(block.contentHash).not.toBe("<<missing>>");
  });
});

describe("parseSeedWorkouts", () => {
  it("parses a well-formed workout, stamping source=seed (hash normalized on merge)", () => {
    const parsed = parseSeedWorkouts([
      {
        id: "quick",
        name: "Quick",
        blockRefs: ["full-body-starter", "core-finisher"],
        restSecondsBetweenExercises: 30,
        restSecondsBetweenBlocks: 90,
        createdAt: "2024-01-01T00:00:00.000Z",
      },
    ]);
    expect(parsed).toHaveLength(1);
    const workout = first(parsed);
    expect(workout.id).toBe("quick");
    expect(workout.name).toBe("Quick");
    expect(workout.source).toBe("seed");
    expect(workout.blockRefs).toEqual(["full-body-starter", "core-finisher"]);
    expect(workout.restSecondsBetweenExercises).toBe(30);
    expect(workout.restSecondsBetweenBlocks).toBe(90);
    expect(workout.createdAt).toBe("2024-01-01T00:00:00.000Z");
  });

  it("returns [] for non-array input (never throws)", () => {
    expect(parseSeedWorkouts({ not: "array" })).toEqual([]);
    expect(parseSeedWorkouts(null)).toEqual([]);
    expect(parseSeedWorkouts("nope")).toEqual([]);
  });

  it("skips malformed entries (missing id / name / no blockRefs)", () => {
    const raw = [
      { id: "ok", name: "Good", blockRefs: ["a"] },
      { name: "no-id", blockRefs: ["a"] },
      { id: "no-name", blockRefs: ["a"] },
      { id: "no-refs", name: "Empty", blockRefs: [] },
      { id: "not-array", name: "X" },
      42,
      null,
    ];
    expect(parseSeedWorkouts(raw).map((w) => w.name)).toEqual(["Good"]);
  });

  it("defaults rests to 0 and supplies a fixed createdAt when absent", () => {
    const workout = first(parseSeedWorkouts([{ id: "x", name: "X", blockRefs: ["a"] }]));
    expect(workout.restSecondsBetweenExercises).toBe(0);
    expect(workout.restSecondsBetweenBlocks).toBe(0);
    expect(typeof workout.createdAt).toBe("string");
    expect(workout.createdAt).not.toBe("");
  });

  it("drops non-string blockRefs and keeps the valid ones", () => {
    const workout = first(
      parseSeedWorkouts([{ id: "x", name: "X", blockRefs: ["a", 5, "", "b", null] }]),
    );
    expect(workout.blockRefs).toEqual(["a", "b"]);
  });
});

describe("buildCatalog with seed workouts (recursive hash normalization)", () => {
  it("normalizes a seed workout's hash against the merged block hashes", () => {
    const ex = parseSeedExercises([{ id: "push-up", name: "Push-up", metricKind: "reps" }]);
    const blocks = parseSeedBlocks([
      {
        id: "starter",
        name: "Starter",
        items: [
          {
            exerciseId: "push-up",
            sets: 3,
            metric: { kind: "reps", reps: 10 },
            restSecondsBetweenSets: 30,
          },
        ],
      },
    ]);
    const workouts = parseSeedWorkouts([
      {
        id: "wk",
        name: "WK",
        blockRefs: ["starter"],
        restSecondsBetweenExercises: 30,
        restSecondsBetweenBlocks: 60,
      },
    ]);
    const seed: Catalog = { exercises: ex, blocks, workouts };
    const merged = buildCatalog(seed, EMPTY);
    expect(merged.workouts).toHaveLength(1);
    const workout = first(merged.workouts);
    // a real, non-empty cyrb53 hash (its blockRef resolved, not the missing sentinel)
    expect(workout.contentHash).not.toBe("");
    expect(workout.contentHash).not.toBe("<<missing>>");
    expect(workout.blockRefs).toEqual(["starter"]);
  });
});
