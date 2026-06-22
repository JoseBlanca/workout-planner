// Tests for the pure editor helpers (spec §7.2): assembling a device Exercise
// from form values (with a recomputed contentHash, id injected for purity) and
// picking an image item out of a clipboard DataTransferItemList.

import { describe, expect, it } from "vitest";
import {
  buildExercise,
  type ExerciseFormValues,
  pickImageItem,
  resolveSaveTarget,
} from "../../src/components/exercise-editor-helpers.ts";
import { exerciseHash } from "../../src/domain/content-hash.ts";
import type { Exercise } from "../../src/domain/types.ts";

const emptyForm: ExerciseFormValues = {
  name: "",
  text: "",
  metricKind: "",
  metricValue: "",
  defaultSets: "",
  defaultRestSeconds: "",
  tags: "",
  image: null,
};

describe("buildExercise", () => {
  it("builds a name-only minimal device exercise", () => {
    const exercise = buildExercise({ ...emptyForm, name: "Burpee" }, "dev-1");
    expect(exercise.id).toBe("dev-1");
    expect(exercise.name).toBe("Burpee");
    expect(exercise.source).toBe("device");
    expect(exercise.text).toBeUndefined();
    expect(exercise.metricKind).toBeUndefined();
    expect(exercise.image).toBeUndefined();
  });

  it("trims the name and drops blank optionals", () => {
    const exercise = buildExercise({ ...emptyForm, name: "  Dip  ", text: "   " }, "id");
    expect(exercise.name).toBe("Dip");
    expect(exercise.text).toBeUndefined();
  });

  it("assembles a full exercise from form values", () => {
    const form: ExerciseFormValues = {
      name: "Plank",
      text: "Hold it.",
      metricKind: "time",
      metricValue: "30",
      defaultSets: "3",
      defaultRestSeconds: "45",
      tags: "core, isometric ,  ",
      image: { kind: "pasted", dataUrl: "data:image/png;base64,AAAA" },
    };
    const exercise = buildExercise(form, "dev-9");
    expect(exercise.metricKind).toBe("time");
    expect(exercise.defaultMetric).toEqual({ kind: "time", seconds: 30 });
    expect(exercise.defaultSets).toBe(3);
    expect(exercise.defaultRestSeconds).toBe(45);
    expect(exercise.tags).toEqual(["core", "isometric"]);
    expect(exercise.image).toEqual({ kind: "pasted", dataUrl: "data:image/png;base64,AAAA" });
  });

  it("builds a reps metric from the metric value", () => {
    const exercise = buildExercise(
      { ...emptyForm, name: "Push-up", metricKind: "reps", metricValue: "12" },
      "id",
    );
    expect(exercise.defaultMetric).toEqual({ kind: "reps", reps: 12 });
  });

  it("omits defaultMetric when no metric kind is chosen", () => {
    const exercise = buildExercise({ ...emptyForm, name: "X", metricValue: "5" }, "id");
    expect(exercise.defaultMetric).toBeUndefined();
    expect(exercise.metricKind).toBeUndefined();
  });

  it("computes a contentHash consistent with exerciseHash", () => {
    const exercise = buildExercise({ ...emptyForm, name: "Plank" }, "id");
    expect(exercise.contentHash).toBe(
      exerciseHash({ ...exercise, contentHash: "x" as Exercise["contentHash"] }),
    );
  });

  it("is pure: identical inputs with different ids share one contentHash (dedup)", () => {
    const form: ExerciseFormValues = { ...emptyForm, name: "Plank", text: "Hold." };
    const a = buildExercise(form, "id-a");
    const b = buildExercise(form, "id-b");
    expect(a.id).not.toBe(b.id);
    expect(a.contentHash).toBe(b.contentHash);
  });
});

// Minimal fakes for DataTransferItemList without a real DOM.
function item(kind: string, type: string): DataTransferItem {
  return { kind, type } as unknown as DataTransferItem;
}
function itemList(items: DataTransferItem[]): DataTransferItemList {
  const list = {
    length: items.length,
    item: (i: number) => items[i] ?? null,
    [Symbol.iterator]: () => items[Symbol.iterator](),
  };
  // index access
  items.forEach((it, i) => {
    (list as unknown as Record<number, DataTransferItem>)[i] = it;
  });
  return list as unknown as DataTransferItemList;
}

describe("pickImageItem", () => {
  it("accepts the first image/* clipboard item", () => {
    const picked = pickImageItem(itemList([item("file", "image/png")]));
    expect(picked?.type).toBe("image/png");
  });

  it("picks the image even when text items come first", () => {
    const picked = pickImageItem(
      itemList([item("string", "text/plain"), item("file", "image/jpeg")]),
    );
    expect(picked?.type).toBe("image/jpeg");
  });

  it("rejects text-only clipboard content (returns null)", () => {
    expect(pickImageItem(itemList([item("string", "text/plain")]))).toBeNull();
  });

  it("returns null for an empty item list", () => {
    expect(pickImageItem(itemList([]))).toBeNull();
  });

  it("returns null for null/undefined input", () => {
    expect(pickImageItem(null)).toBeNull();
    expect(pickImageItem(undefined)).toBeNull();
  });
});

describe("resolveSaveTarget", () => {
  const built = buildExercise({ ...emptyForm, name: "Plank", text: "Hold" }, "new-uuid");

  it("persists and navigates to the new id when no twin exists", () => {
    const target = resolveSaveTarget([], built);
    expect(target).toEqual({ targetId: "new-uuid", shouldPersist: true });
  });

  it("navigates to a seed twin's id and skips persisting when content is identical", () => {
    // A seed exercise with the SAME content but a different id (slug).
    const seed = buildExercise({ ...emptyForm, name: "Plank", text: "Hold" }, "plank");
    const seedAsSeed: Exercise = { ...seed, id: "plank", source: "seed" };
    expect(seedAsSeed.contentHash).toBe(built.contentHash);

    const target = resolveSaveTarget([seedAsSeed], built);
    expect(target).toEqual({ targetId: "plank", shouldPersist: false });
  });

  it("still navigates to the new id when a same-named but different-content exercise exists", () => {
    const other = buildExercise({ ...emptyForm, name: "Plank", text: "Different" }, "plank-2");
    expect(other.contentHash).not.toBe(built.contentHash);
    expect(resolveSaveTarget([other], built)).toEqual({
      targetId: "new-uuid",
      shouldPersist: true,
    });
  });
});
