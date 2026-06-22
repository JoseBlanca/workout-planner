import { describe, expect, it } from "vitest";
import { canonicalize, cyrb53, toContentHash } from "../../src/lib/hash.ts";

describe("cyrb53", () => {
  it("is stable for the same input", () => {
    expect(cyrb53("push-up")).toBe(cyrb53("push-up"));
  });

  it("differs for different input", () => {
    expect(cyrb53("push-up")).not.toBe(cyrb53("plank"));
  });

  it("returns a finite non-negative integer", () => {
    const h = cyrb53("anything");
    expect(Number.isInteger(h)).toBe(true);
    expect(h).toBeGreaterThanOrEqual(0);
  });

  it("varies with the seed", () => {
    expect(cyrb53("x", 0)).not.toBe(cyrb53("x", 1));
  });
});

describe("canonicalize", () => {
  it("is stable across object key insertion order", () => {
    expect(canonicalize({ a: 1, b: 2 })).toBe(canonicalize({ b: 2, a: 1 }));
  });

  it("sorts keys recursively in nested objects", () => {
    expect(canonicalize({ outer: { x: 1, y: 2 } })).toBe(canonicalize({ outer: { y: 2, x: 1 } }));
  });

  it("is array-order-sensitive", () => {
    expect(canonicalize([1, 2, 3])).not.toBe(canonicalize([3, 2, 1]));
  });

  it("treats an explicit undefined property the same as a missing property", () => {
    expect(canonicalize({ a: 1, b: undefined })).toBe(canonicalize({ a: 1 }));
  });

  it("preserves null (distinct from missing)", () => {
    expect(canonicalize({ a: null })).not.toBe(canonicalize({}));
    expect(canonicalize(null)).toBe("null");
  });

  it("handles primitives", () => {
    expect(canonicalize("hi")).toBe('"hi"');
    expect(canonicalize(42)).toBe("42");
    expect(canonicalize(true)).toBe("true");
  });

  it("handles nested objects inside arrays", () => {
    expect(canonicalize([{ a: 1, b: 2 }])).toBe(canonicalize([{ b: 2, a: 1 }]));
  });

  it("keeps undefined array elements positional (as null, like JSON)", () => {
    // arrays preserve order and length; a hole/undefined becomes null
    expect(canonicalize([1, undefined, 3])).toBe(canonicalize([1, null, 3]));
  });
});

describe("toContentHash", () => {
  it("produces equal hashes for equal input", () => {
    expect(toContentHash("abc")).toBe(toContentHash("abc"));
  });

  it("produces different hashes for different input", () => {
    expect(toContentHash("abc")).not.toBe(toContentHash("abd"));
  });

  it("encodes as a base36 string", () => {
    expect(toContentHash("abc")).toMatch(/^[0-9a-z]+$/);
  });
});
