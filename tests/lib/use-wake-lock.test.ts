// Tests for the pure wake-lock decision helper (Part A / M8). The Wake Lock itself
// is a browser API verified manually; the only logic worth unit-testing is WHEN to
// (re)acquire: only while active AND the document is visible.

import { describe, expect, it } from "vitest";
import { shouldHoldWakeLock } from "../../src/lib/use-wake-lock.ts";

describe("shouldHoldWakeLock", () => {
  it("holds when active and the document is visible", () => {
    expect(shouldHoldWakeLock(true, "visible")).toBe(true);
  });

  it("does not hold when inactive even if visible", () => {
    expect(shouldHoldWakeLock(false, "visible")).toBe(false);
  });

  it("does not hold when the document is hidden (browser auto-releases)", () => {
    expect(shouldHoldWakeLock(true, "hidden")).toBe(false);
  });

  it("does not hold when inactive and hidden", () => {
    expect(shouldHoldWakeLock(false, "hidden")).toBe(false);
  });
});
