import { describe, expect, it } from "vitest";
import { DEFAULT_ROUTE, formatRoute, parseRoute, type Route } from "../../src/lib/router.ts";

describe("parseRoute", () => {
  it("parses list routes", () => {
    expect(parseRoute("#/exercises")).toEqual({ kind: "exercises" });
    expect(parseRoute("#/blocks")).toEqual({ kind: "blocks" });
    expect(parseRoute("#/workouts")).toEqual({ kind: "workouts" });
    expect(parseRoute("#/settings")).toEqual({ kind: "settings" });
  });

  it("parses detail routes and extracts the id param", () => {
    expect(parseRoute("#/exercises/push-up")).toEqual({ kind: "exercise-detail", id: "push-up" });
    expect(parseRoute("#/blocks/b1")).toEqual({ kind: "block-detail", id: "b1" });
    expect(parseRoute("#/workouts/w1")).toEqual({ kind: "workout-detail", id: "w1" });
  });

  it("parses the run route and extracts workoutId", () => {
    expect(parseRoute("#/run/w1")).toEqual({ kind: "run", workoutId: "w1" });
  });

  it("never throws on a malformed percent-escape; falls back to the default", () => {
    // decodeURIComponent throws URIError on these; parseRoute must not propagate it.
    expect(() => parseRoute("#/blocks/50%")).not.toThrow();
    expect(parseRoute("#/blocks/50%")).toEqual(DEFAULT_ROUTE);
    expect(() => parseRoute("#/exercises/%E0%A4%A")).not.toThrow();
    expect(parseRoute("#/exercises/%E0%A4%A")).toEqual(DEFAULT_ROUTE);
  });

  it("falls back to the default route for empty/unknown hashes", () => {
    expect(parseRoute("")).toEqual(DEFAULT_ROUTE);
    expect(parseRoute("#")).toEqual(DEFAULT_ROUTE);
    expect(parseRoute("#/")).toEqual(DEFAULT_ROUTE);
    expect(parseRoute("#/nope")).toEqual(DEFAULT_ROUTE);
    expect(parseRoute("#/exercises/a/b/c")).toEqual(DEFAULT_ROUTE);
  });

  it("handles trailing slashes and leading variants", () => {
    expect(parseRoute("#/exercises/")).toEqual({ kind: "exercises" });
    expect(parseRoute("/exercises")).toEqual({ kind: "exercises" });
    expect(parseRoute("#/exercises/push-up/")).toEqual({
      kind: "exercise-detail",
      id: "push-up",
    });
  });

  it("decodes percent-encoded ids", () => {
    expect(parseRoute("#/exercises/push%20up")).toEqual({
      kind: "exercise-detail",
      id: "push up",
    });
  });
});

describe("formatRoute", () => {
  it("formats each route kind to a hash string", () => {
    expect(formatRoute({ kind: "exercises" })).toBe("#/exercises");
    expect(formatRoute({ kind: "exercise-detail", id: "push-up" })).toBe("#/exercises/push-up");
    expect(formatRoute({ kind: "blocks" })).toBe("#/blocks");
    expect(formatRoute({ kind: "block-detail", id: "b1" })).toBe("#/blocks/b1");
    expect(formatRoute({ kind: "workouts" })).toBe("#/workouts");
    expect(formatRoute({ kind: "workout-detail", id: "w1" })).toBe("#/workouts/w1");
    expect(formatRoute({ kind: "run", workoutId: "w1" })).toBe("#/run/w1");
    expect(formatRoute({ kind: "settings" })).toBe("#/settings");
  });

  it("percent-encodes ids", () => {
    expect(formatRoute({ kind: "exercise-detail", id: "push up" })).toBe("#/exercises/push%20up");
  });
});

describe("parse/format round-trip", () => {
  const routes: readonly Route[] = [
    { kind: "exercises" },
    { kind: "exercise-detail", id: "push-up" },
    { kind: "blocks" },
    { kind: "block-detail", id: "b1" },
    { kind: "workouts" },
    { kind: "workout-detail", id: "w1" },
    { kind: "run", workoutId: "w1" },
    { kind: "settings" },
  ];

  it("parse(format(r)) === r for every route", () => {
    for (const route of routes) {
      expect(parseRoute(formatRoute(route))).toEqual(route);
    }
  });
});
