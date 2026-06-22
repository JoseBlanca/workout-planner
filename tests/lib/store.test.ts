import { describe, expect, it } from "vitest";
import type { Block, Exercise, Workout, WorkoutRun } from "../../src/domain/types.ts";
import {
  CURRENT_SCHEMA_VERSION,
  DEFAULT_STORE,
  load,
  STORE_KEY,
  save,
} from "../../src/lib/store.ts";
import { createFakeStorage } from "../fakes/storage.ts";

const exercise: Exercise = {
  id: "push-up",
  name: "Push-up",
  source: "device",
  contentHash: "abc" as Exercise["contentHash"],
};

const block: Block = {
  id: "b1",
  name: "Warm-up",
  items: [
    {
      exerciseId: "push-up",
      sets: 3,
      metric: { kind: "reps", reps: 12 },
      restSecondsBetweenSets: 30,
    },
  ],
  source: "device",
  contentHash: "def" as Block["contentHash"],
};

const workout: Workout = {
  id: "w1",
  name: "Session A",
  blockRefs: ["b1"],
  restSecondsBetweenExercises: 30,
  restSecondsBetweenBlocks: 60,
  createdAt: "2026-01-01T00:00:00.000Z",
  source: "device",
  contentHash: "ghi" as Workout["contentHash"],
};

const run: WorkoutRun = {
  id: "r1",
  workoutId: "w1",
  startedAt: "2026-01-01T00:00:00.000Z",
  currentStepIndex: 0,
  completedStepIndices: [],
  status: "running",
};

describe("store load/save round-trip", () => {
  it("saves a store and loads it back unchanged", () => {
    const storage = createFakeStorage();
    const data = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      exercises: [exercise],
      blocks: [block],
      workouts: [workout],
      currentRun: run,
    };
    const result = save(data, storage);
    expect(result.ok).toBe(true);

    const loaded = load(storage);
    expect(loaded.recovered).toBe(false);
    expect(loaded.data).toEqual(data);
  });

  it("returns the default store when the key is missing", () => {
    const storage = createFakeStorage();
    const loaded = load(storage);
    expect(loaded.recovered).toBe(false);
    expect(loaded.data).toEqual(DEFAULT_STORE);
  });
});

describe("store load resilience", () => {
  it("returns a safe default with recovered flag on corrupt JSON (no throw)", () => {
    const storage = createFakeStorage();
    storage.setItem(STORE_KEY, "{ this is not json");
    const loaded = load(storage);
    expect(loaded.recovered).toBe(true);
    expect(loaded.data).toEqual(DEFAULT_STORE);
  });

  it("returns a safe default with recovered flag on wrong-shape data", () => {
    const storage = createFakeStorage();
    storage.setItem(STORE_KEY, JSON.stringify({ schemaVersion: CURRENT_SCHEMA_VERSION, nope: 1 }));
    const loaded = load(storage);
    expect(loaded.recovered).toBe(true);
    expect(loaded.data).toEqual(DEFAULT_STORE);
  });

  it("treats a non-object payload as corrupt", () => {
    const storage = createFakeStorage();
    storage.setItem(STORE_KEY, JSON.stringify(42));
    const loaded = load(storage);
    expect(loaded.recovered).toBe(true);
    expect(loaded.data).toEqual(DEFAULT_STORE);
  });
});

describe("store migration seam", () => {
  it("routes an older schemaVersion through migration to the current shape", () => {
    const storage = createFakeStorage();
    // v0 had no schemaVersion key (or version 0). Persist a v0-shaped payload.
    storage.setItem(
      STORE_KEY,
      JSON.stringify({
        schemaVersion: 0,
        exercises: [],
        blocks: [],
        workouts: [],
        currentRun: null,
      }),
    );
    const loaded = load(storage);
    expect(loaded.recovered).toBe(false);
    expect(loaded.data.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(loaded.data.exercises).toEqual([]);
  });

  it("falls back safely on an unknown/newer schemaVersion", () => {
    const storage = createFakeStorage();
    storage.setItem(
      STORE_KEY,
      JSON.stringify({
        schemaVersion: CURRENT_SCHEMA_VERSION + 999,
        exercises: [],
        blocks: [],
        workouts: [],
        currentRun: null,
      }),
    );
    const loaded = load(storage);
    expect(loaded.recovered).toBe(true);
    expect(loaded.data).toEqual(DEFAULT_STORE);
  });
});

describe("store save error handling", () => {
  it("returns {ok:false} on a quota/security error instead of throwing", () => {
    const storage = createFakeStorage({ failOnSet: new Error("QuotaExceededError") });
    const result = save(DEFAULT_STORE, storage);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("QuotaExceededError");
    }
  });
});
