// Tests for the pure exercise-removal reference guard (spec §7.1 removal safety):
// which blocks (seed or device) reference a given exercise id?

import { describe, expect, it } from "vitest";
import { blocksReferencing } from "../../src/components/block-references.ts";
import type { Block, BlockItem, ContentHash } from "../../src/domain/types.ts";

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
