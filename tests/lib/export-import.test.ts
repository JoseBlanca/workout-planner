// Tests for the pure export/import logic (spec §6, §6.1, §7.6, §10[Q10]).
//
// The heart of M7: a device catalog round-trips through buildExport -> serialize ->
// parseImport -> applyImport as a NO-OP (everything dedups). Seed entities are never
// exported. Malformed/old/partial files are handled gracefully (no throw). Pasted
// image base64 survives the round-trip. Importing into a NON-empty store merges,
// dedups, and remaps references.

import { describe, expect, it } from "vitest";
import { blockHash, exerciseHash, workoutHash } from "../../src/domain/content-hash.ts";
import type { Catalog } from "../../src/domain/merge.ts";
import type { Block, ContentHash, Exercise, Workout } from "../../src/domain/types.ts";
import {
  applyImport,
  buildExport,
  EXPORT_SCHEMA_VERSION,
  parseImport,
  serializeExport,
} from "../../src/lib/export-import.ts";
import { at, first } from "../helpers.ts";

// --- Fixtures -------------------------------------------------------------

function exercise(over: Partial<Exercise> & { id: string; name: string }): Exercise {
  const draft: Exercise = {
    source: "device",
    contentHash: "" as ContentHash,
    ...over,
  };
  return { ...draft, contentHash: exerciseHash(draft) };
}

const EX_PUSHUP = exercise({
  id: "ex-pushup",
  name: "Push-up",
  text: "Keep your back straight.",
  metricKind: "reps",
  defaultMetric: { kind: "reps", reps: 12 },
  source: "device",
});

const EX_PLANK = exercise({
  id: "ex-plank",
  name: "Plank",
  metricKind: "time",
  defaultMetric: { kind: "time", seconds: 30 },
  source: "device",
});

function buildBlockWithRefs(): Block {
  const exHashById = new Map<string, ContentHash>([
    [EX_PUSHUP.id, EX_PUSHUP.contentHash],
    [EX_PLANK.id, EX_PLANK.contentHash],
  ]);
  const draft: Block = {
    id: "blk-core",
    name: "Core",
    source: "device",
    contentHash: "" as ContentHash,
    items: [
      {
        exerciseId: EX_PUSHUP.id,
        sets: 3,
        metric: { kind: "reps", reps: 12 },
        restSecondsBetweenSets: 30,
      },
      {
        exerciseId: EX_PLANK.id,
        sets: 1,
        metric: { kind: "time", seconds: 30 },
        restSecondsBetweenSets: 0,
      },
    ],
  };
  return { ...draft, contentHash: blockHash(draft, exHashById) };
}

const BLK_CORE = buildBlockWithRefs();

function buildWorkout(): Workout {
  const blkHashById = new Map<string, ContentHash>([[BLK_CORE.id, BLK_CORE.contentHash]]);
  const draft: Workout = {
    id: "wk-morning",
    name: "Morning",
    blockRefs: [BLK_CORE.id],
    restSecondsBetweenExercises: 15,
    restSecondsBetweenBlocks: 60,
    createdAt: "2026-01-01T00:00:00.000Z",
    source: "device",
    contentHash: "" as ContentHash,
  };
  return { ...draft, contentHash: workoutHash(draft, blkHashById) };
}

const WK_MORNING = buildWorkout();

const DEVICE: Catalog = {
  exercises: [EX_PUSHUP, EX_PLANK],
  blocks: [BLK_CORE],
  workouts: [WK_MORNING],
};

const EMPTY: Catalog = { exercises: [], blocks: [], workouts: [] };

// --- buildExport ----------------------------------------------------------

describe("buildExport", () => {
  it("includes a schema version and the injected timestamp", () => {
    const file = buildExport(DEVICE, "2026-06-22T10:00:00.000Z");
    expect(file.schemaVersion).toBe(EXPORT_SCHEMA_VERSION);
    expect(file.exportedAt).toBe("2026-06-22T10:00:00.000Z");
  });

  it("serializes all device entities with their content hashes", () => {
    const file = buildExport(DEVICE, "t");
    expect(file.exercises).toHaveLength(2);
    expect(file.blocks).toHaveLength(1);
    expect(file.workouts).toHaveLength(1);
    expect(first(file.exercises).contentHash).toBe(EX_PUSHUP.contentHash);
  });

  it("EXCLUDES seed entities (exports only source:device)", () => {
    const seedEx = exercise({ id: "seed-1", name: "Seed Squat", source: "seed" });
    const mixed: Catalog = {
      exercises: [EX_PUSHUP, seedEx],
      blocks: [{ ...BLK_CORE, source: "seed" }],
      workouts: [{ ...WK_MORNING, source: "seed" }],
    };
    const file = buildExport(mixed, "t");
    expect(file.exercises.map((e) => e.id)).toEqual(["ex-pushup"]);
    expect(file.blocks).toHaveLength(0);
    expect(file.workouts).toHaveLength(0);
  });

  it("embeds a pasted image's base64 dataUrl", () => {
    const dataUrl =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    const withImage = exercise({
      id: "ex-img",
      name: "With Image",
      image: { kind: "pasted", dataUrl },
      source: "device",
    });
    const file = buildExport({ ...EMPTY, exercises: [withImage] }, "t");
    const exported = first(file.exercises);
    expect(exported.image).toEqual({ kind: "pasted", dataUrl });
  });
});

// --- serializeExport ------------------------------------------------------

describe("serializeExport", () => {
  it("produces valid, pretty JSON that re-parses", () => {
    const file = buildExport(DEVICE, "t");
    const text = serializeExport(file);
    expect(text).toContain("\n"); // pretty-printed
    expect(JSON.parse(text)).toMatchObject({ schemaVersion: EXPORT_SCHEMA_VERSION });
  });
});

// --- parseImport ----------------------------------------------------------

describe("parseImport", () => {
  it("parses a well-formed export into a catalog stamped source:device", () => {
    const text = serializeExport(buildExport(DEVICE, "t"));
    const parsed = parseImport(text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error("expected ok");
    expect(parsed.catalog.exercises).toHaveLength(2);
    expect(parsed.catalog.blocks).toHaveLength(1);
    expect(parsed.catalog.workouts).toHaveLength(1);
    expect(parsed.catalog.exercises.every((e) => e.source === "device")).toBe(true);
  });

  it("recomputes content hashes (a hand-edited/stale hash is corrected)", () => {
    const file = buildExport({ ...EMPTY, exercises: [EX_PUSHUP] }, "t");
    const tampered = {
      ...file,
      exercises: [{ ...EX_PUSHUP, contentHash: "BOGUS" }],
    };
    const parsed = parseImport(JSON.stringify(tampered));
    if (!parsed.ok) throw new Error("expected ok");
    expect(first(parsed.catalog.exercises).contentHash).toBe(EX_PUSHUP.contentHash);
  });

  it("returns a specific error for malformed JSON (no throw)", () => {
    const parsed = parseImport("{ not json ]");
    expect(parsed.ok).toBe(false);
    if (parsed.ok) throw new Error("expected error");
    expect(parsed.error.toLowerCase()).toContain("json");
  });

  it("returns an error for a non-object payload", () => {
    expect(parseImport("42").ok).toBe(false);
    expect(parseImport("[]").ok).toBe(false);
    expect(parseImport("null").ok).toBe(false);
  });

  it("errors on a newer/unknown schemaVersion", () => {
    const file = buildExport(DEVICE, "t");
    const future = JSON.stringify({ ...file, schemaVersion: EXPORT_SCHEMA_VERSION + 99 });
    const parsed = parseImport(future);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) throw new Error("expected error");
    expect(parsed.error.toLowerCase()).toContain("version");
  });

  it("drops malformed entries but keeps valid ones", () => {
    const payload = {
      schemaVersion: EXPORT_SCHEMA_VERSION,
      exportedAt: "t",
      exercises: [
        { id: "ok", name: "Good", source: "device" },
        { id: "", name: "no id" }, // dropped: empty id
        { name: "no id field" }, // dropped: missing id
        "garbage", // dropped: not an object
      ],
      blocks: [],
      workouts: [],
    };
    const parsed = parseImport(JSON.stringify(payload));
    if (!parsed.ok) throw new Error("expected ok");
    expect(parsed.catalog.exercises).toHaveLength(1);
    expect(first(parsed.catalog.exercises).name).toBe("Good");
  });

  it("handles an old/partial file missing the blocks/workouts keys", () => {
    const payload = {
      schemaVersion: EXPORT_SCHEMA_VERSION,
      exportedAt: "t",
      exercises: [{ id: "e", name: "Solo", source: "device" }],
      // no blocks, no workouts keys
    };
    const parsed = parseImport(JSON.stringify(payload));
    if (!parsed.ok) throw new Error("expected ok");
    expect(parsed.catalog.exercises).toHaveLength(1);
    expect(parsed.catalog.blocks).toHaveLength(0);
    expect(parsed.catalog.workouts).toHaveLength(0);
  });

  it("does not crash on a huge base64 image string", () => {
    const huge = `data:image/png;base64,${"A".repeat(200000)}`;
    const payload = {
      schemaVersion: EXPORT_SCHEMA_VERSION,
      exportedAt: "t",
      exercises: [
        { id: "big", name: "Big", image: { kind: "pasted", dataUrl: huge }, source: "device" },
      ],
      blocks: [],
      workouts: [],
    };
    const parsed = parseImport(JSON.stringify(payload));
    if (!parsed.ok) throw new Error("expected ok");
    const ex = first(parsed.catalog.exercises);
    expect(ex.image).toEqual({ kind: "pasted", dataUrl: huge });
  });
});

// --- round-trip & applyImport --------------------------------------------

describe("round-trip", () => {
  it("export -> serialize -> parse -> applyImport into the SAME store is a no-op", () => {
    const text = serializeExport(buildExport(DEVICE, "t"));
    const parsed = parseImport(text);
    if (!parsed.ok) throw new Error("expected ok");
    const result = applyImport(DEVICE, parsed.catalog);
    // Everything dedups: nothing added.
    expect(result.exercises.added).toBe(0);
    expect(result.exercises.deduped).toBe(2);
    expect(result.blocks.added).toBe(0);
    expect(result.blocks.deduped).toBe(1);
    expect(result.workouts.added).toBe(0);
    expect(result.workouts.deduped).toBe(1);
    // Ids stay stable (dedup onto existing).
    expect(result.catalog.exercises.map((e) => e.id).sort()).toEqual(
      DEVICE.exercises.map((e) => e.id).sort(),
    );
    expect(result.unresolved).toHaveLength(0);
  });

  it("a pasted image survives the round-trip and dedups", () => {
    const dataUrl = "data:image/png;base64,QUJD";
    const withImage = exercise({
      id: "ex-img",
      name: "Imaged",
      image: { kind: "pasted", dataUrl },
      source: "device",
    });
    const device: Catalog = { ...EMPTY, exercises: [withImage] };
    const text = serializeExport(buildExport(device, "t"));
    const parsed = parseImport(text);
    if (!parsed.ok) throw new Error("expected ok");
    expect(first(parsed.catalog.exercises).image).toEqual({ kind: "pasted", dataUrl });
    const result = applyImport(device, parsed.catalog);
    expect(result.exercises.added).toBe(0);
    expect(result.exercises.deduped).toBe(1);
  });

  it("importing into an EMPTY store adds everything", () => {
    const text = serializeExport(buildExport(DEVICE, "t"));
    const parsed = parseImport(text);
    if (!parsed.ok) throw new Error("expected ok");
    const result = applyImport(EMPTY, parsed.catalog);
    expect(result.exercises.added).toBe(2);
    expect(result.blocks.added).toBe(1);
    expect(result.workouts.added).toBe(1);
  });

  it("importing into a NON-empty store remaps a block's exerciseId when its exercise dedups", () => {
    // Existing store has the push-up already. The imported block references a
    // DIFFERENT id for the same-content push-up; after dedup the block item must
    // be remapped to the existing exercise id, and the block itself dedups too.
    const existing: Catalog = { ...EMPTY, exercises: [EX_PUSHUP] };

    // Build an incoming catalog where the same-content push-up carries a different id.
    const renamedPushup = exercise({ ...EX_PUSHUP, id: "imported-pushup", source: "device" });
    const exHashById = new Map<string, ContentHash>([
      [renamedPushup.id, renamedPushup.contentHash],
    ]);
    const importedBlockDraft: Block = {
      id: "imported-block",
      name: "Core",
      source: "device",
      contentHash: "" as ContentHash,
      items: [
        {
          exerciseId: renamedPushup.id,
          sets: 3,
          metric: { kind: "reps", reps: 12 },
          restSecondsBetweenSets: 30,
        },
      ],
    };
    const importedBlock: Block = {
      ...importedBlockDraft,
      contentHash: blockHash(importedBlockDraft, exHashById),
    };
    const incoming: Catalog = {
      exercises: [renamedPushup],
      blocks: [importedBlock],
      workouts: [],
    };

    const result = applyImport(existing, incoming);
    // The push-up dedups onto the existing one.
    expect(result.exercises.added).toBe(0);
    expect(result.exercises.deduped).toBe(1);
    // The block is added (existing had none), but its item now points at the
    // EXISTING exercise id, not the imported one.
    expect(result.blocks.added).toBe(1);
    const mergedBlock = first(result.catalog.blocks);
    expect(at(mergedBlock.items, 0).exerciseId).toBe(EX_PUSHUP.id);
    expect(result.unresolved).toHaveLength(0);
  });
});

// --- import enforces the integer/positive invariant (M4 parity) ----------
// A hand-edited file (the stated §6.1 use case) must not inject sets/reps/seconds
// the editor forbids; otherwise the run view shows "Set 2 of 2.5" / "-3 reps".

describe("parseImport — numeric invariants", () => {
  const envelope = (exercises: unknown[], blocks: unknown[], workouts: unknown[] = []): string =>
    JSON.stringify({ schemaVersion: EXPORT_SCHEMA_VERSION, exercises, blocks, workouts });

  it("drops a block item with non-integer sets (and the block, if it has no valid item)", () => {
    const text = envelope(
      [{ id: "e1", name: "Push" }],
      [
        {
          id: "b1",
          name: "B",
          items: [
            {
              exerciseId: "e1",
              sets: 2.5,
              metric: { kind: "reps", reps: 10 },
              restSecondsBetweenSets: 0,
            },
          ],
        },
      ],
    );
    const r = parseImport(text);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.catalog.blocks).toHaveLength(0);
    }
  });

  it("drops a block item with a negative/zero reps metric", () => {
    const text = envelope(
      [{ id: "e1", name: "Push" }],
      [
        {
          id: "b1",
          name: "B",
          items: [
            {
              exerciseId: "e1",
              sets: 3,
              metric: { kind: "reps", reps: -3 },
              restSecondsBetweenSets: 0,
            },
            {
              exerciseId: "e1",
              sets: 2,
              metric: { kind: "time", seconds: 30.5 },
              restSecondsBetweenSets: 0,
            },
            {
              exerciseId: "e1",
              sets: 3,
              metric: { kind: "reps", reps: 12 },
              restSecondsBetweenSets: 15,
            },
          ],
        },
      ],
    );
    const r = parseImport(text);
    expect(r.ok).toBe(true);
    if (r.ok) {
      // only the one valid item survives
      expect(r.catalog.blocks).toHaveLength(1);
      expect(at(r.catalog.blocks, 0).items).toHaveLength(1);
    }
  });

  it("drops invalid exercise number defaults instead of importing them", () => {
    const text = envelope(
      [{ id: "e1", name: "Push", defaultSets: 2.5, defaultRestSeconds: -1 }],
      [],
    );
    const r = parseImport(text);
    expect(r.ok).toBe(true);
    if (r.ok) {
      const ex = first(r.catalog.exercises);
      expect(ex.defaultSets).toBeUndefined();
      expect(ex.defaultRestSeconds).toBeUndefined();
    }
  });

  it("drops a block item with a negative rest", () => {
    const text = envelope(
      [{ id: "e1", name: "Push" }],
      [
        {
          id: "b1",
          name: "B",
          items: [
            {
              exerciseId: "e1",
              sets: 3,
              metric: { kind: "reps", reps: 10 },
              restSecondsBetweenSets: -5,
            },
          ],
        },
      ],
    );
    const r = parseImport(text);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.catalog.blocks).toHaveLength(0);
    }
  });
});

// --- round-trip with REAL app builders (the load-bearing dedup contract) -
// The export keeps each entity's stored contentHash; parseImport recomputes it.
// Dedup only fires if those match. This test builds entities with the SAME
// builders the app uses (not the local fixtures), so a future divergence in how
// buildExercise/buildBlock/buildWorkout handle fields would break this test
// rather than silently duplicating data on every import.

describe("round-trip with real app builders is a no-op", () => {
  it("dedups exercises, blocks and workouts built via the editor helpers", async () => {
    const { buildExercise, EMPTY_FORM } = await import(
      "../../src/components/exercise-editor-helpers.ts"
    );
    const { buildBlock } = await import("../../src/components/block-editor-helpers.ts");
    const { buildWorkout } = await import("../../src/components/workout-editor-helpers.ts");

    const ex = buildExercise(
      {
        ...EMPTY_FORM,
        name: "Push-up",
        text: "**down** then up",
        metricKind: "reps",
        metricValue: "12",
      },
      "ex-id",
    );
    const exHashById = new Map([[ex.id, ex.contentHash]]);
    const blk = buildBlock(
      {
        name: "Upper",
        items: [
          {
            exerciseId: ex.id,
            sets: 3,
            metric: { kind: "reps", reps: 12 },
            restSecondsBetweenSets: 30,
          },
        ],
      },
      "blk-id",
      exHashById,
    );
    const blkHashById = new Map([[blk.id, blk.contentHash]]);
    const wk = buildWorkout(
      {
        name: "Day 1",
        blockRefs: [blk.id],
        restSecondsBetweenExercises: 20,
        restSecondsBetweenBlocks: 60,
      },
      "wk-id",
      blkHashById,
      "2026-06-22T00:00:00.000Z",
    );

    const device: Catalog = { exercises: [ex], blocks: [blk], workouts: [wk] };

    // export -> serialize -> parse -> apply back into the SAME store
    const text = serializeExport(buildExport(device, "2026-06-22T00:00:00.000Z"));
    const parsed = parseImport(text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }
    const result = applyImport(device, parsed.catalog);

    expect(result.exercises).toEqual({ added: 0, deduped: 1 });
    expect(result.blocks).toEqual({ added: 0, deduped: 1 });
    expect(result.workouts).toEqual({ added: 0, deduped: 1 });
    expect(result.catalog.exercises).toHaveLength(1);
    expect(result.catalog.blocks).toHaveLength(1);
    expect(result.catalog.workouts).toHaveLength(1);
    expect(result.unresolved).toHaveLength(0);
  });
});
