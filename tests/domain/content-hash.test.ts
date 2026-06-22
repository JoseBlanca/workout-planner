import { describe, expect, it } from "vitest";
import { blockHash, exerciseHash, workoutHash } from "../../src/domain/content-hash.ts";
import type { Block, ContentHash, Exercise, Workout } from "../../src/domain/types.ts";
import { at, first } from "../helpers.ts";

// --- helpers -------------------------------------------------------------

function makeExercise(overrides: Partial<Exercise> = {}): Exercise {
  return {
    id: "x1",
    name: "Push-up",
    text: "Keep your back straight.",
    image: { kind: "repo", path: "push-up.png" },
    metricKind: "reps",
    defaultMetric: { kind: "reps", reps: 12 },
    defaultSets: 3,
    defaultRestSeconds: 30,
    tags: ["chest", "bodyweight"],
    source: "seed",
    contentHash: "ignored" as ContentHash,
    ...overrides,
  };
}

function makeBlock(overrides: Partial<Block> = {}): Block {
  return {
    id: "b1",
    name: "Upper body",
    items: [
      {
        exerciseId: "x1",
        sets: 3,
        metric: { kind: "reps", reps: 12 },
        restSecondsBetweenSets: 30,
      },
    ],
    source: "device",
    contentHash: "ignored" as ContentHash,
    ...overrides,
  };
}

function makeWorkout(overrides: Partial<Workout> = {}): Workout {
  return {
    id: "w1",
    name: "Morning",
    blockRefs: ["b1"],
    restSecondsBetweenExercises: 15,
    restSecondsBetweenBlocks: 60,
    createdAt: "2026-01-01T00:00:00.000Z",
    source: "device",
    contentHash: "ignored" as ContentHash,
    ...overrides,
  };
}

// --- exerciseHash --------------------------------------------------------

describe("exerciseHash", () => {
  it("is equal for identical content (ignoring id/source/contentHash)", () => {
    const a = makeExercise({ id: "a", source: "seed" });
    const b = makeExercise({ id: "b", source: "device", contentHash: "z" as ContentHash });
    expect(exerciseHash(a)).toBe(exerciseHash(b));
  });

  it.each([
    ["name", { name: "Plank" }],
    ["text", { text: "Different instructions." }],
    ["metricKind", { metricKind: "time" as const }],
    ["defaultMetric", { defaultMetric: { kind: "reps" as const, reps: 10 } }],
    ["defaultSets", { defaultSets: 4 }],
    ["defaultRestSeconds", { defaultRestSeconds: 45 }],
    ["tags", { tags: ["legs"] }],
    ["image path", { image: { kind: "repo" as const, path: "other.png" } }],
  ])("changes when %s changes", (_label, override) => {
    expect(exerciseHash(makeExercise())).not.toBe(exerciseHash(makeExercise(override)));
  });

  it("dedups two pasted images with the same dataUrl", () => {
    const a = makeExercise({
      id: "a",
      image: { kind: "pasted", dataUrl: "data:image/png;base64,AAAA" },
    });
    const b = makeExercise({
      id: "b",
      image: { kind: "pasted", dataUrl: "data:image/png;base64,AAAA" },
    });
    expect(exerciseHash(a)).toBe(exerciseHash(b));
  });

  it("differs for pasted images with different dataUrl", () => {
    const a = makeExercise({ image: { kind: "pasted", dataUrl: "data:image/png;base64,AAAA" } });
    const b = makeExercise({ image: { kind: "pasted", dataUrl: "data:image/png;base64,BBBB" } });
    expect(exerciseHash(a)).not.toBe(exerciseHash(b));
  });

  it("differs between a repo image and a pasted image even if string matches", () => {
    const a = makeExercise({ image: { kind: "repo", path: "x" } });
    const b = makeExercise({ image: { kind: "pasted", dataUrl: "x" } });
    expect(exerciseHash(a)).not.toBe(exerciseHash(b));
  });

  it("treats a missing optional field consistently", () => {
    // Two minimal exercises (no text) hash equally; adding text changes the hash.
    const minimal: Exercise = {
      id: "m1",
      name: "Push-up",
      source: "device",
      contentHash: "ignored" as ContentHash,
    };
    const minimalAgain: Exercise = { ...minimal, id: "m2", source: "seed" };
    expect(exerciseHash(minimal)).toBe(exerciseHash(minimalAgain));
    expect(exerciseHash(minimal)).not.toBe(exerciseHash({ ...minimal, text: "now with text" }));
  });
});

// --- blockHash -----------------------------------------------------------

describe("blockHash", () => {
  const lookup = (exHash: ContentHash) =>
    new Map<string, ContentHash>([
      ["x1", exHash],
      ["x2", "exh2" as ContentHash],
    ]);

  it("depends on the child exercise content hash, not the exercise id", () => {
    const block = makeBlock();
    const withHashA = blockHash(block, lookup("exhA" as ContentHash));
    const withHashB = blockHash(block, lookup("exhB" as ContentHash));
    expect(withHashA).not.toBe(withHashB);
  });

  it("is stable for equal inputs", () => {
    const block = makeBlock();
    const map = lookup("exhA" as ContentHash);
    expect(blockHash(block, map)).toBe(blockHash(block, map));
  });

  it("changes when the block name changes", () => {
    const map = lookup("exhA" as ContentHash);
    expect(blockHash(makeBlock(), map)).not.toBe(blockHash(makeBlock({ name: "Lower body" }), map));
  });

  it.each([
    ["sets", { sets: 5 }],
    ["metric", { metric: { kind: "time" as const, seconds: 60 } }],
    ["restSecondsBetweenSets", { restSecondsBetweenSets: 90 }],
  ])("changes when an item's %s changes", (_label, itemOverride) => {
    const map = lookup("exhA" as ContentHash);
    const base = makeBlock();
    const changed = makeBlock({
      items: [{ ...first(base.items), ...itemOverride }],
    });
    expect(blockHash(base, map)).not.toBe(blockHash(changed, map));
  });

  it("changes when items are reordered", () => {
    const map = lookup("exhA" as ContentHash);
    const items = [
      {
        exerciseId: "x1",
        sets: 3,
        metric: { kind: "reps" as const, reps: 12 },
        restSecondsBetweenSets: 30,
      },
      {
        exerciseId: "x2",
        sets: 2,
        metric: { kind: "reps" as const, reps: 8 },
        restSecondsBetweenSets: 20,
      },
    ];
    const a = makeBlock({ items });
    const b = makeBlock({ items: [at(items, 1), at(items, 0)] });
    expect(blockHash(a, map)).not.toBe(blockHash(b, map));
  });

  it("uses a deterministic sentinel for a missing exercise (no throw)", () => {
    const empty = new Map<string, ContentHash>();
    expect(() => blockHash(makeBlock(), empty)).not.toThrow();
    // two blocks both missing the same ref hash equally
    expect(blockHash(makeBlock(), empty)).toBe(blockHash(makeBlock(), empty));
    // missing differs from resolved
    expect(blockHash(makeBlock(), empty)).not.toBe(
      blockHash(makeBlock(), lookup("exhA" as ContentHash)),
    );
  });
});

// --- workoutHash ---------------------------------------------------------

describe("workoutHash", () => {
  const blockLookup = (bHash: ContentHash) =>
    new Map<string, ContentHash>([
      ["b1", bHash],
      ["b2", "blkh2" as ContentHash],
    ]);

  it("depends on child block hashes", () => {
    const workout = makeWorkout();
    expect(workoutHash(workout, blockLookup("blkA" as ContentHash))).not.toBe(
      workoutHash(workout, blockLookup("blkB" as ContentHash)),
    );
  });

  it("is stable for equal inputs", () => {
    const map = blockLookup("blkA" as ContentHash);
    expect(workoutHash(makeWorkout(), map)).toBe(workoutHash(makeWorkout(), map));
  });

  it("changes when the workout name changes", () => {
    const map = blockLookup("blkA" as ContentHash);
    expect(workoutHash(makeWorkout(), map)).not.toBe(
      workoutHash(makeWorkout({ name: "Evening" }), map),
    );
  });

  it.each([
    ["restSecondsBetweenExercises", { restSecondsBetweenExercises: 99 }],
    ["restSecondsBetweenBlocks", { restSecondsBetweenBlocks: 99 }],
  ])("changes when %s changes", (_label, override) => {
    const map = blockLookup("blkA" as ContentHash);
    expect(workoutHash(makeWorkout(), map)).not.toBe(workoutHash(makeWorkout(override), map));
  });

  it("changes when block refs are reordered", () => {
    const map = new Map<string, ContentHash>([
      ["b1", "blk1" as ContentHash],
      ["b2", "blk2" as ContentHash],
    ]);
    const a = makeWorkout({ blockRefs: ["b1", "b2"] });
    const b = makeWorkout({ blockRefs: ["b2", "b1"] });
    expect(workoutHash(a, map)).not.toBe(workoutHash(b, map));
  });

  it("ignores createdAt (not content)", () => {
    const map = blockLookup("blkA" as ContentHash);
    expect(workoutHash(makeWorkout({ createdAt: "2020-01-01T00:00:00.000Z" }), map)).toBe(
      workoutHash(makeWorkout({ createdAt: "2030-01-01T00:00:00.000Z" }), map),
    );
  });

  it("uses a deterministic sentinel for a missing block (no throw)", () => {
    const empty = new Map<string, ContentHash>();
    expect(() => workoutHash(makeWorkout(), empty)).not.toThrow();
    expect(workoutHash(makeWorkout(), empty)).toBe(workoutHash(makeWorkout(), empty));
  });
});
