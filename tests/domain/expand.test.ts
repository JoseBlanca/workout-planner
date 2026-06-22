import { describe, expect, it } from "vitest";
import { expandWorkout, type Step } from "../../src/domain/expand.ts";
import type { Block, ContentHash, Exercise, Workout } from "../../src/domain/types.ts";
import { at } from "../helpers.ts";

// --- fixtures ------------------------------------------------------------

function exercise(overrides: Partial<Exercise> & { id: string; name: string }): Exercise {
  return {
    source: "device",
    contentHash: "h" as ContentHash,
    ...overrides,
  };
}

function block(overrides: Partial<Block> & { id: string; items: Block["items"] }): Block {
  return {
    name: "Block",
    source: "device",
    contentHash: "h" as ContentHash,
    ...overrides,
  };
}

function workout(overrides: Partial<Workout> & { blockRefs: readonly string[] }): Workout {
  return {
    id: "w1",
    name: "Workout",
    restSecondsBetweenExercises: 60,
    restSecondsBetweenBlocks: 120,
    createdAt: "2026-01-01T00:00:00.000Z",
    source: "device",
    contentHash: "h" as ContentHash,
    ...overrides,
  };
}

function mapById<T extends { id: string }>(items: readonly T[]): Map<string, T> {
  return new Map(items.map((i) => [i.id, i]));
}

function kinds(steps: readonly Step[]): readonly string[] {
  return steps.map((s) => s.kind);
}

const PUSHUP = exercise({ id: "e-push", name: "Push-up", metricKind: "reps" });
const PLANK = exercise({ id: "e-plank", name: "Plank", metricKind: "time" });
const SQUAT = exercise({ id: "e-squat", name: "Squat", metricKind: "reps" });

function repsItem(exerciseId: string, sets: number, restSets = 0): Block["items"][number] {
  return { exerciseId, sets, metric: { kind: "reps", reps: 10 }, restSecondsBetweenSets: restSets };
}

function timeItem(exerciseId: string, sets: number, restSets = 0): Block["items"][number] {
  return {
    exerciseId,
    sets,
    metric: { kind: "time", seconds: 30 },
    restSecondsBetweenSets: restSets,
  };
}

// --- single set ----------------------------------------------------------

describe("expandWorkout — single set", () => {
  it("emits exactly one set step with no leading or trailing rest", () => {
    const b = block({ id: "b1", items: [repsItem("e-push", 1)] });
    const w = workout({ blockRefs: ["b1"] });
    const steps = expandWorkout(w, mapById([b]), mapById([PUSHUP]));
    expect(kinds(steps)).toEqual(["set"]);
    const step = at(steps, 0);
    expect(step.kind).toBe("set");
    if (step.kind === "set") {
      expect(step.missing).toBe(false);
      expect(step.exerciseName).toBe("Push-up");
      expect(step.metric).toEqual({ kind: "reps", reps: 10 });
      expect(step.setNumber).toBe(1);
      expect(step.setCount).toBe(1);
      expect(step.blockName).toBe("Block");
    }
  });
});

// --- multi-set with rest-between-sets ------------------------------------

describe("expandWorkout — multi-set", () => {
  it("interleaves rest-between-sets between consecutive sets of one item", () => {
    const b = block({ id: "b1", items: [repsItem("e-push", 3, 30)] });
    const w = workout({ blockRefs: ["b1"] });
    const steps = expandWorkout(w, mapById([b]), mapById([PUSHUP]));
    expect(kinds(steps)).toEqual(["set", "rest", "set", "rest", "set"]);
    const rest = at(steps, 1);
    if (rest.kind === "rest") {
      expect(rest.seconds).toBe(30);
      expect(rest.level).toBe("set");
    }
    const set2 = at(steps, 2);
    if (set2.kind === "set") {
      expect(set2.setNumber).toBe(2);
      expect(set2.setCount).toBe(3);
    }
  });

  it("omits the between-sets rest when it is zero", () => {
    const b = block({ id: "b1", items: [repsItem("e-push", 3, 0)] });
    const w = workout({ blockRefs: ["b1"] });
    const steps = expandWorkout(w, mapById([b]), mapById([PUSHUP]));
    expect(kinds(steps)).toEqual(["set", "set", "set"]);
  });
});

// --- multi-exercise within a block ---------------------------------------

describe("expandWorkout — multi-exercise (same block)", () => {
  it("inserts rest-between-exercises at the exercise boundary, not between-sets", () => {
    const b = block({ id: "b1", items: [repsItem("e-push", 2, 30), timeItem("e-plank", 1)] });
    const w = workout({ blockRefs: ["b1"], restSecondsBetweenExercises: 45 });
    const steps = expandWorkout(w, mapById([b]), mapById([PUSHUP, PLANK]));
    // push set, rest(set), push set, rest(exercise), plank set
    expect(kinds(steps)).toEqual(["set", "rest", "set", "rest", "set"]);
    const exerciseRest = at(steps, 3);
    if (exerciseRest.kind === "rest") {
      expect(exerciseRest.seconds).toBe(45);
      expect(exerciseRest.level).toBe("exercise");
      expect(exerciseRest.nextExerciseName).toBe("Plank");
    }
  });

  it("omits the between-exercises rest when it is zero", () => {
    const b = block({ id: "b1", items: [repsItem("e-push", 1), repsItem("e-squat", 1)] });
    const w = workout({ blockRefs: ["b1"], restSecondsBetweenExercises: 0 });
    const steps = expandWorkout(w, mapById([b]), mapById([PUSHUP, SQUAT]));
    expect(kinds(steps)).toEqual(["set", "set"]);
  });
});

// --- multi-block ---------------------------------------------------------

describe("expandWorkout — multi-block", () => {
  it("inserts a single between-blocks rest at the block boundary", () => {
    const b1 = block({ id: "b1", items: [repsItem("e-push", 1)] });
    const b2 = block({ id: "b2", items: [repsItem("e-squat", 1)] });
    const w = workout({
      blockRefs: ["b1", "b2"],
      restSecondsBetweenExercises: 45,
      restSecondsBetweenBlocks: 90,
    });
    const steps = expandWorkout(w, mapById([b1, b2]), mapById([PUSHUP, SQUAT]));
    expect(kinds(steps)).toEqual(["set", "rest", "set"]);
    const rest = at(steps, 1);
    if (rest.kind === "rest") {
      expect(rest.seconds).toBe(90);
      expect(rest.level).toBe("block");
      expect(rest.nextExerciseName).toBe("Squat");
    }
  });

  it("omits the between-blocks rest when it is zero", () => {
    const b1 = block({ id: "b1", items: [repsItem("e-push", 1)] });
    const b2 = block({ id: "b2", items: [repsItem("e-squat", 1)] });
    const w = workout({ blockRefs: ["b1", "b2"], restSecondsBetweenBlocks: 0 });
    const steps = expandWorkout(w, mapById([b1, b2]), mapById([PUSHUP, SQUAT]));
    expect(kinds(steps)).toEqual(["set", "set"]);
  });
});

// --- rest precedence: highest boundary wins ------------------------------

describe("expandWorkout — rest precedence", () => {
  it("uses the block-level rest (not exercise-level) at a block boundary", () => {
    const b1 = block({ id: "b1", items: [repsItem("e-push", 1)] });
    const b2 = block({ id: "b2", items: [repsItem("e-squat", 1)] });
    const w = workout({
      blockRefs: ["b1", "b2"],
      restSecondsBetweenExercises: 45,
      restSecondsBetweenBlocks: 90,
    });
    const steps = expandWorkout(w, mapById([b1, b2]), mapById([PUSHUP, SQUAT]));
    const rest = steps.find((s) => s.kind === "rest");
    expect(rest?.kind === "rest" && rest.seconds).toBe(90);
  });
});

// --- missing references --------------------------------------------------

describe("expandWorkout — missing references", () => {
  it("emits a marked-missing set step for a block ref with no block (no throw)", () => {
    const w = workout({ blockRefs: ["nope"] });
    const steps = expandWorkout(w, new Map(), new Map());
    expect(kinds(steps)).toEqual(["set"]);
    const step = at(steps, 0);
    expect(step.kind === "set" && step.missing).toBe(true);
  });

  it("emits a marked-missing set step for a block item with no exercise (no throw)", () => {
    const b = block({ id: "b1", items: [repsItem("ghost", 2, 0)] });
    const w = workout({ blockRefs: ["b1"] });
    const steps = expandWorkout(w, mapById([b]), new Map());
    expect(kinds(steps)).toEqual(["set", "set"]);
    const step = at(steps, 0);
    if (step.kind === "set") {
      expect(step.missing).toBe(true);
      expect(step.exerciseName).toContain("Missing");
    }
  });
});

// --- exact step counts for a known fixture -------------------------------

describe("expandWorkout — exact step count fixture", () => {
  it("counts steps for a two-block workout precisely", () => {
    // Block A: push-up 3 sets (rest 30 between sets), plank 2 sets (rest 0)
    // Block B: squat 2 sets (rest 20 between sets)
    const a = block({
      id: "a",
      name: "A",
      items: [repsItem("e-push", 3, 30), timeItem("e-plank", 2, 0)],
    });
    const b = block({ id: "b", name: "B", items: [repsItem("e-squat", 2, 20)] });
    const w = workout({
      blockRefs: ["a", "b"],
      restSecondsBetweenExercises: 45,
      restSecondsBetweenBlocks: 90,
    });
    const steps = expandWorkout(w, mapById([a, b]), mapById([PUSHUP, PLANK, SQUAT]));
    // A push: set,rest(30),set,rest(30),set  (5)
    // exercise boundary push->plank: rest(45) (1)
    // A plank: set,set (2)  [rest 0 omitted]
    // block boundary A->B: rest(90) (1)
    // B squat: set,rest(20),set (3)
    expect(kinds(steps)).toEqual([
      "set",
      "rest",
      "set",
      "rest",
      "set",
      "rest",
      "set",
      "set",
      "rest",
      "set",
      "rest",
      "set",
    ]);
    expect(steps.length).toBe(12);
    expect(steps.filter((s) => s.kind === "set").length).toBe(7);
    expect(steps.filter((s) => s.kind === "rest").length).toBe(5);
  });

  it("returns no steps for a workout with no block refs", () => {
    const w = workout({ blockRefs: [] });
    expect(expandWorkout(w, new Map(), new Map())).toEqual([]);
  });
});

// --- malformed input: an item with zero sets -----------------------------
// sets >= 1 is enforced in the editor, but a malformed seed/import could reach
// expandWorkout. A zero-set item must contribute NO steps and NO orphan rest
// (no leading/trailing/dangling rest around it).

describe("expandWorkout — zero-set item (malformed)", () => {
  it("does not emit a leading rest when the first item has zero sets", () => {
    const b = block({ id: "b1", items: [repsItem("e-push", 0), repsItem("e-squat", 1)] });
    const w = workout({ blockRefs: ["b1"], restSecondsBetweenExercises: 60 });
    const steps = expandWorkout(w, mapById([b]), mapById([PUSHUP, SQUAT]));
    expect(kinds(steps)).toEqual(["set"]);
    expect(at(steps, 0).kind).toBe("set");
  });

  it("does not emit a trailing rest when the last item has zero sets", () => {
    const b = block({ id: "b1", items: [repsItem("e-push", 1), repsItem("e-squat", 0)] });
    const w = workout({ blockRefs: ["b1"], restSecondsBetweenExercises: 60 });
    const steps = expandWorkout(w, mapById([b]), mapById([PUSHUP, SQUAT]));
    expect(kinds(steps)).toEqual(["set"]);
  });

  it("does not emit a rest around a zero-set item in the middle", () => {
    const b = block({
      id: "b1",
      items: [repsItem("e-push", 1), repsItem("e-plank", 0), repsItem("e-squat", 1)],
    });
    const w = workout({ blockRefs: ["b1"], restSecondsBetweenExercises: 60 });
    const steps = expandWorkout(w, mapById([b]), mapById([PUSHUP, PLANK, SQUAT]));
    // Exactly one exercise-boundary rest, between the two real set steps.
    expect(kinds(steps)).toEqual(["set", "rest", "set"]);
  });
});
