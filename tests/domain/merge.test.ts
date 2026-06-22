import { describe, expect, it } from "vitest";
import { blockHash, exerciseHash, workoutHash } from "../../src/domain/content-hash.ts";
import { type Catalog, mergeCatalog, mergeImport } from "../../src/domain/merge.ts";
import type { Block, ContentHash, Exercise, Workout } from "../../src/domain/types.ts";
import { first } from "../helpers.ts";

// --- builders: produce entities with correct (recomputed) content hashes ----

function exercise(id: string, name: string, source: "seed" | "device" = "device"): Exercise {
  const base = {
    id,
    name,
    source,
    contentHash: "" as ContentHash,
  } satisfies Exercise;
  return { ...base, contentHash: exerciseHash(base) };
}

function block(
  id: string,
  name: string,
  exerciseId: string,
  exHashById: ReadonlyMap<string, ContentHash>,
  source: "seed" | "device" = "device",
): Block {
  const base: Block = {
    id,
    name,
    items: [
      {
        exerciseId,
        sets: 3,
        metric: { kind: "reps", reps: 10 },
        restSecondsBetweenSets: 30,
      },
    ],
    source,
    contentHash: "" as ContentHash,
  };
  return { ...base, contentHash: blockHash(base, exHashById) };
}

function workout(
  id: string,
  name: string,
  blockRef: string,
  blkHashById: ReadonlyMap<string, ContentHash>,
  source: "seed" | "device" = "device",
): Workout {
  const base: Workout = {
    id,
    name,
    blockRefs: [blockRef],
    restSecondsBetweenExercises: 15,
    restSecondsBetweenBlocks: 60,
    createdAt: "2026-01-01T00:00:00.000Z",
    source,
    contentHash: "" as ContentHash,
  };
  return { ...base, contentHash: workoutHash(base, blkHashById) };
}

const empty: Catalog = { exercises: [], blocks: [], workouts: [] };

function exMap(exercises: readonly Exercise[]): Map<string, ContentHash> {
  return new Map(exercises.map((e) => [e.id, e.contentHash]));
}
function blkMap(blocks: readonly Block[]): Map<string, ContentHash> {
  return new Map(blocks.map((b) => [b.id, b.contentHash]));
}

// A small fixture catalog: one exercise -> one block -> one workout.
function fixture(prefix: string, idSuffix = ""): Catalog {
  const ex = exercise(`${prefix}-ex${idSuffix}`, "Push-up", "seed");
  const blk = block(`${prefix}-blk${idSuffix}`, "Upper", ex.id, exMap([ex]), "seed");
  const wk = workout(`${prefix}-wk${idSuffix}`, "Morning", blk.id, blkMap([blk]), "seed");
  return { exercises: [ex], blocks: [blk], workouts: [wk] };
}

// --- tests ------------------------------------------------------------------

describe("mergeImport", () => {
  it("adds a brand-new catalog into an empty existing", () => {
    const incoming = fixture("a");
    const result = mergeImport(empty, incoming);
    expect(result.catalog.exercises).toHaveLength(1);
    expect(result.catalog.blocks).toHaveLength(1);
    expect(result.catalog.workouts).toHaveLength(1);
    expect(result.exercises.added).toBe(1);
    expect(result.exercises.deduped).toBe(0);
  });

  it("re-importing an identical catalog is a no-op (everything deduped)", () => {
    const existing = fixture("a");
    const result = mergeImport(existing, existing);
    expect(result.catalog.exercises).toHaveLength(1);
    expect(result.catalog.blocks).toHaveLength(1);
    expect(result.catalog.workouts).toHaveLength(1);
    expect(result.exercises.added).toBe(0);
    expect(result.exercises.deduped).toBe(1);
    expect(result.blocks.deduped).toBe(1);
    expect(result.workouts.deduped).toBe(1);
    // existing ids are preserved
    expect(first(result.catalog.exercises).id).toBe("a-ex");
    expect(first(result.catalog.blocks).id).toBe("a-blk");
    expect(first(result.catalog.workouts).id).toBe("a-wk");
    expect(result.unresolved).toHaveLength(0);
  });

  it("dedups an exercise present under a different id and remaps block refs", () => {
    const existing = fixture("a");
    // same content, different ids throughout
    const incoming = fixture("a", "-dup"); // ids a-ex-dup etc but identical content
    const result = mergeImport(existing, incoming);

    expect(result.catalog.exercises).toHaveLength(1);
    expect(first(result.catalog.exercises).id).toBe("a-ex"); // existing kept
    expect(result.exercises.deduped).toBe(1);

    // the incoming block was deduped (same content once exercise remapped)
    expect(result.catalog.blocks).toHaveLength(1);
    expect(first(result.catalog.blocks).id).toBe("a-blk");
    expect(first(first(result.catalog.blocks).items).exerciseId).toBe("a-ex");

    // the incoming workout deduped too
    expect(result.catalog.workouts).toHaveLength(1);
    expect(first(result.catalog.workouts).id).toBe("a-wk");
    expect(result.unresolved).toHaveLength(0);
  });

  it("remaps a new block's exercise ref to an already-existing deduped exercise", () => {
    const existing = fixture("a");
    const incomingEx = exercise("b-ex", "Push-up", "device"); // same content as a-ex
    // a genuinely new block (different name) referencing the duplicate exercise
    const incomingBlk = block("b-blk", "Brand New Block", "b-ex", exMap([incomingEx]), "device");
    const result = mergeImport(existing, {
      exercises: [incomingEx],
      blocks: [incomingBlk],
      workouts: [],
    });

    expect(result.exercises.deduped).toBe(1);
    expect(result.exercises.added).toBe(0);
    expect(result.blocks.added).toBe(1);
    const added = result.catalog.blocks.find((b) => b.id === "b-blk");
    if (added === undefined) {
      throw new Error("expected block b-blk to be present");
    }
    // its exercise ref was remapped to the existing exercise id
    expect(first(added.items).exerciseId).toBe("a-ex");
  });

  it("remaps a new workout's block ref to an already-existing deduped block", () => {
    const existing = fixture("a");
    const incomingEx = exercise("b-ex", "Push-up", "device");
    const incomingBlk = block("b-blk", "Upper", "b-ex", exMap([incomingEx]), "device"); // same content as a-blk
    const incomingWk = workout(
      "b-wk",
      "Totally Different Workout",
      "b-blk",
      blkMap([incomingBlk]),
      "device",
    );
    const result = mergeImport(existing, {
      exercises: [incomingEx],
      blocks: [incomingBlk],
      workouts: [incomingWk],
    });

    expect(result.blocks.deduped).toBe(1);
    expect(result.workouts.added).toBe(1);
    const added = result.catalog.workouts.find((w) => w.id === "b-wk");
    if (added === undefined) {
      throw new Error("expected workout b-wk to be present");
    }
    expect(first(added.blockRefs)).toBe("a-blk");
  });

  it("marks an unresolved exercise reference as missing without throwing", () => {
    // incoming block references an exercise id that exists nowhere
    const dangling: Block = {
      id: "d-blk",
      name: "Dangling",
      items: [
        {
          exerciseId: "ghost",
          sets: 3,
          metric: { kind: "reps", reps: 10 },
          restSecondsBetweenSets: 30,
        },
      ],
      source: "device",
      contentHash: "" as ContentHash,
    };
    const fixed: Block = { ...dangling, contentHash: blockHash(dangling, new Map()) };

    const run = () => mergeImport(empty, { exercises: [], blocks: [fixed], workouts: [] });
    expect(run).not.toThrow();
    const result = run();
    expect(result.catalog.blocks).toHaveLength(1); // not dropped
    expect(result.unresolved).toContainEqual({
      from: "block",
      entityId: "d-blk",
      refKind: "exercise",
      missingId: "ghost",
    });
  });

  it("marks an unresolved block reference in a workout as missing", () => {
    const danglingWk: Workout = {
      id: "d-wk",
      name: "Dangling",
      blockRefs: ["ghost-block"],
      restSecondsBetweenExercises: 15,
      restSecondsBetweenBlocks: 60,
      createdAt: "2026-01-01T00:00:00.000Z",
      source: "device",
      contentHash: "" as ContentHash,
    };
    const fixed: Workout = {
      ...danglingWk,
      contentHash: workoutHash(danglingWk, new Map()),
    };
    const result = mergeImport(empty, {
      exercises: [],
      blocks: [],
      workouts: [fixed],
    });
    expect(result.catalog.workouts).toHaveLength(1);
    expect(result.unresolved).toContainEqual({
      from: "workout",
      entityId: "d-wk",
      refKind: "block",
      missingId: "ghost-block",
    });
  });
});

describe("mergeCatalog", () => {
  it("folds multiple sources with dedup (seed + identical import = no dupes)", () => {
    const seed = fixture("a");
    const result = mergeCatalog(seed, seed, empty);
    expect(result.catalog.exercises).toHaveLength(1);
    expect(result.catalog.blocks).toHaveLength(1);
    expect(result.catalog.workouts).toHaveLength(1);
  });

  it("returns an empty catalog for no sources", () => {
    const result = mergeCatalog();
    expect(result.catalog).toEqual(empty);
    expect(result.unresolved).toHaveLength(0);
  });
});
