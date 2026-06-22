// Tests for the pure block-filter helper (spec §7.1). Search is by block name,
// case-insensitive; an optional exercise-name resolver also matches blocks that
// contain an exercise whose name matches the query.

import { describe, expect, it } from "vitest";
import { filterBlocks } from "../../src/components/block-filter.ts";
import type { Block, BlockItem, ContentHash } from "../../src/domain/types.ts";

function item(exerciseId: string): BlockItem {
  return { exerciseId, sets: 3, metric: { kind: "reps", reps: 10 }, restSecondsBetweenSets: 30 };
}

function block(name: string, exerciseIds: readonly string[] = []): Block {
  return {
    id: name.toLowerCase(),
    name,
    items: exerciseIds.map(item),
    source: "device",
    contentHash: "x" as ContentHash,
  };
}

const blocks: readonly Block[] = [
  block("Upper Body", ["push-up"]),
  block("Lower Body", ["squat"]),
  block("Core Circuit", ["plank", "mountain-climber"]),
];

describe("filterBlocks", () => {
  it("returns the whole list (order preserved) for an empty query", () => {
    expect(filterBlocks(blocks, "")).toEqual(blocks);
    expect(filterBlocks(blocks, "   ")).toEqual(blocks);
  });

  it("matches block names case-insensitively", () => {
    expect(filterBlocks(blocks, "body").map((b) => b.name)).toEqual(["Upper Body", "Lower Body"]);
    expect(filterBlocks(blocks, "CORE").map((b) => b.name)).toEqual(["Core Circuit"]);
  });

  it("returns an empty list when nothing matches", () => {
    expect(filterBlocks(blocks, "zzz")).toEqual([]);
  });

  it("matches by contained exercise name when a resolver is supplied", () => {
    const nameOf = (id: string): string | undefined =>
      id === "plank" ? "Plank" : id === "push-up" ? "Push-up" : undefined;
    expect(filterBlocks(blocks, "plank", nameOf).map((b) => b.name)).toEqual(["Core Circuit"]);
    expect(filterBlocks(blocks, "push", nameOf).map((b) => b.name)).toEqual(["Upper Body"]);
  });

  it("without a resolver, exercise names do not match", () => {
    expect(filterBlocks(blocks, "plank")).toEqual([]);
  });
});
