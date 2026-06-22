// Tests for the pure workout-filter helper (spec §7.1). Search is by workout name,
// case-insensitive; an optional block-name resolver also matches workouts that
// reference a block whose name matches the query.

import { describe, expect, it } from "vitest";
import { filterWorkouts } from "../../src/components/workout-filter.ts";
import type { ContentHash, Workout } from "../../src/domain/types.ts";

function workout(name: string, blockRefs: readonly string[] = []): Workout {
  return {
    id: name.toLowerCase(),
    name,
    blockRefs,
    restSecondsBetweenExercises: 30,
    restSecondsBetweenBlocks: 60,
    createdAt: "2026-01-01T00:00:00.000Z",
    source: "device",
    contentHash: "x" as ContentHash,
  };
}

const workouts: readonly Workout[] = [
  workout("Leg Day", ["legs"]),
  workout("Push Day", ["chest", "shoulders"]),
  workout("Full Body Blast", ["full-body-starter"]),
];

describe("filterWorkouts", () => {
  it("returns the whole list (order preserved) for an empty query", () => {
    expect(filterWorkouts(workouts, "")).toEqual(workouts);
    expect(filterWorkouts(workouts, "   ")).toEqual(workouts);
  });

  it("matches workout names case-insensitively", () => {
    expect(filterWorkouts(workouts, "day").map((w) => w.name)).toEqual(["Leg Day", "Push Day"]);
    expect(filterWorkouts(workouts, "FULL").map((w) => w.name)).toEqual(["Full Body Blast"]);
  });

  it("returns an empty list when nothing matches", () => {
    expect(filterWorkouts(workouts, "zzz")).toEqual([]);
  });

  it("matches by contained block name when a resolver is supplied", () => {
    const nameOf = (id: string): string | undefined =>
      id === "legs" ? "Leg Circuit" : id === "chest" ? "Chest Pump" : undefined;
    expect(filterWorkouts(workouts, "pump", nameOf).map((w) => w.name)).toEqual(["Push Day"]);
    expect(filterWorkouts(workouts, "circuit", nameOf).map((w) => w.name)).toEqual(["Leg Day"]);
  });

  it("without a resolver, block names do not match", () => {
    expect(filterWorkouts(workouts, "legs")).toEqual([]);
  });
});
