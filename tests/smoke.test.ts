import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const rootDir = resolve(import.meta.dirname, "..");

describe("project setup", () => {
  it("declares the workout-planner package", () => {
    const pkg = JSON.parse(readFileSync(resolve(rootDir, "package.json"), "utf8"));

    expect(pkg.name).toBe("workout-planner");
    expect(pkg.dependencies).toMatchObject({ react: expect.any(String) });
  });

  it("builds for the GitHub Pages base path", () => {
    const viteConfig = readFileSync(resolve(rootDir, "vite.config.ts"), "utf8");

    expect(viteConfig).toContain('base: "/workout-planner/"');
  });
});
