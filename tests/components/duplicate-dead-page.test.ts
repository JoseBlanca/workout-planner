// Integration test for the "Duplicate twice → dead page" fix (Part B / M8).
//
// Repro of the bug: duplicating a block/workout used a fixed " (copy)" suffix, so a
// second duplicate of the same source was content-IDENTICAL to the first. Entities
// dedup by content hash on the merge (spec §6.1), so the second copy was dropped and
// navigating to its freshly-minted id landed on a dead "not found" page.
//
// This drives the real pieces the catalogs use — `uniqueCopyName` for the name,
// `buildBlock`/`buildWorkout` for the hash, and the merge (`mergeCatalog`) for dedup
// — and asserts BOTH minted ids survive the merge (i.e. both copies are findable).

import { describe, expect, it } from "vitest";
import { buildBlock, formFromBlock } from "../../src/components/block-editor-helpers.ts";
import { uniqueCopyName } from "../../src/components/duplicate-name.ts";
import { buildWorkout, formFromWorkout } from "../../src/components/workout-editor-helpers.ts";
import { exerciseHash } from "../../src/domain/content-hash.ts";
import { type Catalog, mergeCatalog } from "../../src/domain/merge.ts";
import type { Block, ContentHash, Exercise, Workout } from "../../src/domain/types.ts";

function exercise(id: string): Exercise {
  const base: Exercise = {
    id,
    name: "Push-up",
    source: "seed",
    contentHash: "" as ContentHash,
  };
  return { ...base, contentHash: exerciseHash(base) };
}

function seedBlock(exerciseId: string): Block {
  const base: Block = {
    id: "legs",
    name: "Legs",
    source: "seed",
    items: [
      { exerciseId, sets: 3, metric: { kind: "reps", reps: 10 }, restSecondsBetweenSets: 30 },
    ],
    contentHash: "" as ContentHash,
  };
  const hashLookup = new Map([[exerciseId, exercise(exerciseId).contentHash]]);
  return buildBlock(formFromBlock(base), base.id, hashLookup);
}

describe("duplicate twice does not create a dead page (blocks)", () => {
  it("both minted copy ids survive the merge with distinct names", () => {
    const ex = exercise("push-up");
    const source = seedBlock(ex.id);
    const hashLookup = new Map([[ex.id, ex.contentHash]]);

    // First duplicate: uniquified name against [source].
    const names1 = [source.name];
    const copy1 = buildBlock(
      { ...formFromBlock(source), name: uniqueCopyName(source.name, names1) },
      "copy-1-id",
      hashLookup,
    );
    expect(copy1.name).toBe("Legs (copy)");

    // Second duplicate: uniquified against [source, copy1].
    const names2 = [source.name, copy1.name];
    const copy2 = buildBlock(
      { ...formFromBlock(source), name: uniqueCopyName(source.name, names2) },
      "copy-2-id",
      hashLookup,
    );
    expect(copy2.name).toBe("Legs (copy 2)");

    // Distinct names → distinct content hashes → neither dedups onto the other.
    expect(copy2.contentHash).not.toBe(copy1.contentHash);

    const device: Catalog = { exercises: [], blocks: [copy1, copy2], workouts: [] };
    const seed: Catalog = { exercises: [ex], blocks: [source], workouts: [] };
    const merged = mergeCatalog(seed, device);

    // The bug was: copy2's id is absent → dead page. Now both ids are present.
    expect(merged.catalog.blocks.some((b) => b.id === "copy-1-id")).toBe(true);
    expect(merged.catalog.blocks.some((b) => b.id === "copy-2-id")).toBe(true);
  });
});

describe("duplicate twice does not create a dead page (workouts)", () => {
  it("both minted copy ids survive the merge with distinct names", () => {
    const block: Block = (() => {
      const base: Block = {
        id: "legs",
        name: "Legs",
        source: "seed",
        items: [
          {
            exerciseId: "push-up",
            sets: 3,
            metric: { kind: "reps", reps: 10 },
            restSecondsBetweenSets: 30,
          },
        ],
        contentHash: "" as ContentHash,
      };
      return buildBlock(
        formFromBlock(base),
        base.id,
        new Map([["push-up", exercise("push-up").contentHash]]),
      );
    })();
    const ex = exercise("push-up");
    const hashLookup = new Map([[block.id, block.contentHash]]);

    const source: Workout = buildWorkout(
      {
        name: "Morning",
        blockRefs: [block.id],
        restSecondsBetweenExercises: 10,
        restSecondsBetweenBlocks: 20,
      },
      "src-id",
      hashLookup,
      "2024-01-01T00:00:00.000Z",
    );
    const seedSource: Workout = { ...source, source: "seed" };

    const copy1 = buildWorkout(
      { ...formFromWorkout(seedSource), name: uniqueCopyName(seedSource.name, [seedSource.name]) },
      "wcopy-1",
      hashLookup,
      "2024-01-02T00:00:00.000Z",
    );
    const copy2 = buildWorkout(
      {
        ...formFromWorkout(seedSource),
        name: uniqueCopyName(seedSource.name, [seedSource.name, copy1.name]),
      },
      "wcopy-2",
      hashLookup,
      "2024-01-03T00:00:00.000Z",
    );
    expect(copy1.name).toBe("Morning (copy)");
    expect(copy2.name).toBe("Morning (copy 2)");
    expect(copy2.contentHash).not.toBe(copy1.contentHash);

    const seed: Catalog = { exercises: [ex], blocks: [block], workouts: [seedSource] };
    const device: Catalog = { exercises: [], blocks: [], workouts: [copy1, copy2] };
    const merged = mergeCatalog(seed, device);

    expect(merged.catalog.workouts.some((w) => w.id === "wcopy-1")).toBe(true);
    expect(merged.catalog.workouts.some((w) => w.id === "wcopy-2")).toBe(true);
  });
});
