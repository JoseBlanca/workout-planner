// Tests for the pure block-editor helpers (spec §4 defaults/overrides, §5, §7.3).
// The component holds form state and side effects (id generation, navigation) at
// the edge; these functions are pure so assembly, validation, item operations and
// the device-edit-in-place vs seed-duplicate logic are unit-tested directly.

import { describe, expect, it } from "vitest";
import {
  addItem,
  type BlockFormValues,
  buildBlock,
  DEFAULT_REPS,
  DEFAULT_REST_SECONDS,
  DEFAULT_SETS,
  DEFAULT_TIME_SECONDS,
  defaultItemFor,
  EMPTY_BLOCK_FORM,
  formFromBlock,
  removeItem,
  reorderItem,
  resolveBlockSaveTarget,
  validateBlock,
} from "../../src/components/block-editor-helpers.ts";
import { blockHash, exerciseHash } from "../../src/domain/content-hash.ts";
import type { Block, BlockItem, ContentHash, Exercise } from "../../src/domain/types.ts";
import { at, first } from "../helpers.ts";

function exercise(over: Partial<Exercise> = {}): Exercise {
  const base: Exercise = {
    id: "push-up",
    name: "Push-up",
    source: "seed",
    contentHash: "x" as ContentHash,
    ...over,
  };
  return { ...base, contentHash: exerciseHash(base) };
}

function repsItem(exerciseId: string, reps = 10, sets = 3, rest = 30): BlockItem {
  return { exerciseId, sets, metric: { kind: "reps", reps }, restSecondsBetweenSets: rest };
}

/** Hash lookup mirroring how the component builds it: id -> exercise content hash. */
function hashLookup(...exercises: readonly Exercise[]): Map<string, ContentHash> {
  return new Map(exercises.map((e) => [e.id, e.contentHash]));
}

describe("defaultItemFor", () => {
  it("prefills sets / metric / rest from the exercise's defaults", () => {
    const ex = exercise({
      id: "plank",
      name: "Plank",
      metricKind: "time",
      defaultMetric: { kind: "time", seconds: 30 },
      defaultSets: 4,
      defaultRestSeconds: 45,
    });
    expect(defaultItemFor(ex)).toEqual({
      exerciseId: "plank",
      sets: 4,
      metric: { kind: "time", seconds: 30 },
      restSecondsBetweenSets: 45,
    });
  });

  it("falls back to reps constants when the exercise has no defaults", () => {
    const ex = exercise({ id: "burpee", name: "Burpee" });
    expect(defaultItemFor(ex)).toEqual({
      exerciseId: "burpee",
      sets: DEFAULT_SETS,
      metric: { kind: "reps", reps: DEFAULT_REPS },
      restSecondsBetweenSets: DEFAULT_REST_SECONDS,
    });
  });

  it("uses a time metric default when the exercise's natural metric is time but lacks a value", () => {
    const ex = exercise({ id: "wall-sit", name: "Wall sit", metricKind: "time" });
    expect(defaultItemFor(ex).metric).toEqual({ kind: "time", seconds: DEFAULT_TIME_SECONDS });
  });
});

describe("addItem / removeItem", () => {
  it("appends a new item to the list", () => {
    const items = [repsItem("a")];
    const next = addItem(items, repsItem("b"));
    expect(next).toHaveLength(2);
    expect(at(next, 1).exerciseId).toBe("b");
    // pure: original untouched
    expect(items).toHaveLength(1);
  });

  it("removes the item at the given index", () => {
    const items = [repsItem("a"), repsItem("b"), repsItem("c")];
    const next = removeItem(items, 1);
    expect(next.map((i) => i.exerciseId)).toEqual(["a", "c"]);
    expect(items).toHaveLength(3);
  });

  it("removeItem out of bounds is a no-op copy", () => {
    const items = [repsItem("a")];
    expect(removeItem(items, 5).map((i) => i.exerciseId)).toEqual(["a"]);
  });
});

describe("reorderItem", () => {
  const items = [repsItem("a"), repsItem("b"), repsItem("c")];

  it("moves a middle item up", () => {
    expect(reorderItem(items, 1, 0).map((i) => i.exerciseId)).toEqual(["b", "a", "c"]);
  });

  it("moves a middle item down", () => {
    expect(reorderItem(items, 1, 2).map((i) => i.exerciseId)).toEqual(["a", "c", "b"]);
  });

  it("first-up is a no-op (from clamps at 0)", () => {
    expect(reorderItem(items, 0, -1).map((i) => i.exerciseId)).toEqual(["a", "b", "c"]);
  });

  it("last-down is a no-op (to clamps at end)", () => {
    expect(reorderItem(items, 2, 3).map((i) => i.exerciseId)).toEqual(["a", "b", "c"]);
  });

  it("is pure: the input is not mutated", () => {
    reorderItem(items, 0, 2);
    expect(items.map((i) => i.exerciseId)).toEqual(["a", "b", "c"]);
  });
});

describe("validateBlock", () => {
  const ok: BlockFormValues = {
    name: "Upper body",
    items: [repsItem("push-up")],
  };

  it("accepts a named block with one valid item", () => {
    expect(validateBlock(ok)).toEqual({ ok: true });
  });

  it("rejects a blank name", () => {
    const r = validateBlock({ ...ok, name: "   " });
    expect(r.ok).toBe(false);
  });

  it("rejects an empty item list", () => {
    const r = validateBlock({ ...ok, items: [] });
    expect(r.ok).toBe(false);
  });

  it("rejects sets < 1", () => {
    const r = validateBlock({ ...ok, items: [repsItem("a", 10, 0)] });
    expect(r.ok).toBe(false);
  });

  it("rejects reps < 1", () => {
    const r = validateBlock({ ...ok, items: [repsItem("a", 0)] });
    expect(r.ok).toBe(false);
  });

  it("rejects time seconds < 1", () => {
    const item: BlockItem = {
      exerciseId: "a",
      sets: 3,
      metric: { kind: "time", seconds: 0 },
      restSecondsBetweenSets: 30,
    };
    expect(validateBlock({ ...ok, items: [item] }).ok).toBe(false);
  });

  it("rejects negative rest", () => {
    const r = validateBlock({ ...ok, items: [repsItem("a", 10, 3, -1)] });
    expect(r.ok).toBe(false);
  });

  it("accepts zero rest", () => {
    expect(validateBlock({ ...ok, items: [repsItem("a", 10, 3, 0)] }).ok).toBe(true);
  });

  it("rejects non-integer sets (2.5 sets is meaningless and breaks run expansion)", () => {
    expect(validateBlock({ ...ok, items: [repsItem("a", 10, 2.5)] }).ok).toBe(false);
  });

  it("rejects non-integer reps", () => {
    expect(validateBlock({ ...ok, items: [repsItem("a", 10.5)] }).ok).toBe(false);
  });

  it("rejects non-integer time seconds", () => {
    const item: BlockItem = {
      exerciseId: "a",
      sets: 3,
      metric: { kind: "time", seconds: 30.5 },
      restSecondsBetweenSets: 30,
    };
    expect(validateBlock({ ...ok, items: [item] }).ok).toBe(false);
  });

  it("rejects non-integer rest", () => {
    expect(validateBlock({ ...ok, items: [repsItem("a", 10, 3, 15.5)] }).ok).toBe(false);
  });
});

describe("buildBlock", () => {
  const ex = exercise({ id: "push-up" });
  const form: BlockFormValues = { name: "  Upper  ", items: [repsItem("push-up", 12, 3, 30)] };

  it("assembles a device block with a trimmed name and the given id", () => {
    const block = buildBlock(form, "blk-1", hashLookup(ex));
    expect(block.id).toBe("blk-1");
    expect(block.name).toBe("Upper");
    expect(block.source).toBe("device");
    expect(block.items).toHaveLength(1);
  });

  it("computes a contentHash consistent with blockHash over the exercise hashes", () => {
    const block = buildBlock(form, "blk-1", hashLookup(ex));
    const expected = blockHash({ ...block, contentHash: "x" as ContentHash }, hashLookup(ex));
    expect(block.contentHash).toBe(expected);
  });

  it("is pure: identical content with different ids share one hash (dedup)", () => {
    const a = buildBlock(form, "id-a", hashLookup(ex));
    const b = buildBlock(form, "id-b", hashLookup(ex));
    expect(a.id).not.toBe(b.id);
    expect(a.contentHash).toBe(b.contentHash);
  });

  it("editing a device block recomputes its hash (different content -> different hash)", () => {
    const original = buildBlock(form, "blk-1", hashLookup(ex));
    const edited = buildBlock(
      { ...form, items: [repsItem("push-up", 20, 5, 60)] },
      "blk-1",
      hashLookup(ex),
    );
    expect(edited.id).toBe(original.id);
    expect(edited.contentHash).not.toBe(original.contentHash);
  });
});

describe("formFromBlock", () => {
  it("prefills form values from an existing block", () => {
    const block: Block = {
      id: "blk-1",
      name: "Upper",
      items: [repsItem("push-up")],
      source: "device",
      contentHash: "x" as ContentHash,
    };
    const form = formFromBlock(block);
    expect(form.name).toBe("Upper");
    expect(form.items).toEqual(block.items);
  });
});

describe("resolveBlockSaveTarget", () => {
  const ex = exercise({ id: "push-up" });
  const form: BlockFormValues = { name: "Upper", items: [repsItem("push-up")] };

  it("editing a device block in place persists its own id (even if a twin exists)", () => {
    const built = buildBlock(form, "blk-1", hashLookup(ex));
    // a content-identical twin in the catalog must NOT redirect an in-place edit
    const twin: Block = { ...built, id: "other" };
    expect(resolveBlockSaveTarget([twin], built, "blk-1")).toEqual({
      targetId: "blk-1",
      shouldPersist: true,
    });
  });

  it("create mode with no twin: persists under the new id", () => {
    const built = buildBlock(form, "new-uuid", hashLookup(ex));
    expect(resolveBlockSaveTarget([], built, null)).toEqual({
      targetId: "new-uuid",
      shouldPersist: true,
    });
  });

  it("create / duplicate that matches a seed twin: navigates to the twin, skips persisting", () => {
    const built = buildBlock(form, "new-uuid", hashLookup(ex));
    const seedTwin: Block = { ...built, id: "seed-block", source: "seed" };
    expect(resolveBlockSaveTarget([seedTwin], built, null)).toEqual({
      targetId: "seed-block",
      shouldPersist: false,
    });
  });
});

describe("EMPTY_BLOCK_FORM", () => {
  it("is a blank create-mode form", () => {
    expect(EMPTY_BLOCK_FORM.name).toBe("");
    expect(EMPTY_BLOCK_FORM.items).toEqual([]);
  });
});

describe("end-to-end item building", () => {
  it("default item from a seed exercise feeds a valid block", () => {
    const ex = exercise({
      id: "plank",
      defaultMetric: { kind: "time", seconds: 30 },
      defaultSets: 3,
      defaultRestSeconds: 45,
    });
    const item = defaultItemFor(ex);
    const form: BlockFormValues = { name: "Core", items: addItem([], item) };
    expect(validateBlock(form)).toEqual({ ok: true });
    const block = buildBlock(form, "blk-x", hashLookup(ex));
    expect(first(block.items).metric).toEqual({ kind: "time", seconds: 30 });
  });
});
