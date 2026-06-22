// Tests for the pure reference guards (spec §7.1 removal safety):
// - which blocks (seed or device) reference a given exercise id?
// - which workouts (seed or device) reference a given block id?

import { describe, expect, it } from "vitest";
import { blocksReferencing, workoutsReferencing } from "../../src/components/block-references.ts";
import type { Block, BlockItem, ContentHash, Workout } from "../../src/domain/types.ts";

function item(exerciseId: string): BlockItem {
  return { exerciseId, sets: 3, metric: { kind: "reps", reps: 10 }, restSecondsBetweenSets: 30 };
}

function block(id: string, exerciseIds: readonly string[], source: Block["source"]): Block {
  return {
    id,
    name: id,
    items: exerciseIds.map(item),
    source,
    contentHash: "x" as ContentHash,
  };
}

const blocks: readonly Block[] = [
  block("upper", ["push-up", "dip"], "device"),
  block("core-seed", ["plank", "push-up"], "seed"),
  block("legs", ["squat"], "device"),
];

describe("blocksReferencing", () => {
  it("lists every block (seed or device) that uses the exercise", () => {
    const refs = blocksReferencing("push-up", blocks);
    expect(refs.map((b) => b.id)).toEqual(["upper", "core-seed"]);
  });

  it("returns an empty list when nothing references it", () => {
    expect(blocksReferencing("burpee", blocks)).toEqual([]);
  });

  it("counts a block once even if it references the exercise twice", () => {
    const dup = block("twice", ["push-up", "push-up"], "device");
    expect(blocksReferencing("push-up", [dup])).toHaveLength(1);
  });

  it("matches across both seed and device sources", () => {
    expect(blocksReferencing("plank", blocks).map((b) => b.id)).toEqual(["core-seed"]);
    expect(blocksReferencing("squat", blocks).map((b) => b.id)).toEqual(["legs"]);
  });
});

function workout(id: string, blockRefs: readonly string[], source: Workout["source"]): Workout {
  return {
    id,
    name: id,
    blockRefs,
    restSecondsBetweenExercises: 30,
    restSecondsBetweenBlocks: 60,
    createdAt: "2026-01-01T00:00:00.000Z",
    source,
    contentHash: "x" as ContentHash,
  };
}

const workouts: readonly Workout[] = [
  workout("leg-day", ["legs", "core-seed"], "device"),
  workout("full-body-seed", ["upper", "legs"], "seed"),
  workout("push", ["upper"], "device"),
];

describe("workoutsReferencing", () => {
  it("lists every workout (seed or device) that references the block", () => {
    expect(workoutsReferencing("legs", workouts).map((w) => w.id)).toEqual([
      "leg-day",
      "full-body-seed",
    ]);
  });

  it("returns an empty list when nothing references it", () => {
    expect(workoutsReferencing("ghost", workouts)).toEqual([]);
  });

  it("counts a workout once even if it references the block twice", () => {
    const dup = workout("twice", ["upper", "upper"], "device");
    expect(workoutsReferencing("upper", [dup])).toHaveLength(1);
  });

  it("matches across both seed and device sources", () => {
    expect(workoutsReferencing("upper", workouts).map((w) => w.id)).toEqual([
      "full-body-seed",
      "push",
    ]);
    expect(workoutsReferencing("core-seed", workouts).map((w) => w.id)).toEqual(["leg-day"]);
  });
});
