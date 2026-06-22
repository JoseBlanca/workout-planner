// Tests for `uniqueCopyName` (Part B / M8): the shared helper that names a
// duplicated entity so the copy is content-DISTINCT from any prior copy and never
// dedups onto an earlier one (the "Duplicate twice → dead page" bug class). The
// suffix sequence is "X (copy)", "X (copy 2)", "X (copy 3)", …

import { describe, expect, it } from "vitest";
import { uniqueCopyName } from "../../src/components/duplicate-name.ts";

describe("uniqueCopyName", () => {
  it("appends ' (copy)' when no copy exists yet", () => {
    expect(uniqueCopyName("Legs", [])).toBe("Legs (copy)");
  });

  it("uses ' (copy 2)' when the first copy already exists", () => {
    expect(uniqueCopyName("Legs", ["Legs (copy)"])).toBe("Legs (copy 2)");
  });

  it("uses ' (copy 3)' when the first two copies exist", () => {
    expect(uniqueCopyName("Legs", ["Legs (copy)", "Legs (copy 2)"])).toBe("Legs (copy 3)");
  });

  it("ignores the order of the existing names", () => {
    expect(uniqueCopyName("Legs", ["Legs (copy 2)", "Legs (copy)"])).toBe("Legs (copy 3)");
  });

  it("skips gaps and lands on the first free numbered slot", () => {
    // Only "(copy)" and "(copy 3)" present: "(copy 2)" is the first free name.
    expect(uniqueCopyName("Legs", ["Legs (copy)", "Legs (copy 3)"])).toBe("Legs (copy 2)");
  });

  it("treats unrelated names as no collision", () => {
    expect(uniqueCopyName("Legs", ["Arms", "Legs of steel"])).toBe("Legs (copy)");
  });

  it("handles a base that already ends in ' (copy)' sanely", () => {
    // Duplicating an already-copied entity: the base IS "Legs (copy)", so the next
    // free name is "Legs (copy) (copy)", not a collision with the source itself.
    expect(uniqueCopyName("Legs (copy)", ["Legs (copy)"])).toBe("Legs (copy) (copy)");
  });

  it("is stable for an empty base name", () => {
    expect(uniqueCopyName("", [])).toBe(" (copy)");
  });
});
