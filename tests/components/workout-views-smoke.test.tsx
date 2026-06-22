// @vitest-environment jsdom
// Render smoke tests for the workout catalog + editor (react-dom, no testing
// library, mirroring block-views-smoke.test.tsx). They pin behavior worth
// asserting: the catalog header + Add-new link, the create-mode editor's name field
// + empty-state + "Create workout" button + rest inputs. Seed `fetch` is stubbed to
// fail so the views render deterministically on device data alone. Visual layout is
// verified by hand.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkoutCatalog } from "../../src/components/WorkoutCatalog.tsx";
import { WorkoutEditor } from "../../src/components/WorkoutEditor.tsx";

let container: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.reject(new Error("no network in test"))),
  );
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
  vi.unstubAllGlobals();
});

function render(node: React.ReactNode): HTMLElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(node);
  });
  return container;
}

describe("WorkoutCatalog", () => {
  it("renders the heading, search, and an Add-new link to the new editor", () => {
    const el = render(<WorkoutCatalog />);
    expect(el.querySelector("h1")?.textContent).toBe("Workouts");
    expect(el.querySelector('input[type="search"]')).not.toBeNull();
    const addNew = Array.from(el.querySelectorAll("a")).find((a) => a.textContent === "Add new");
    expect(addNew?.getAttribute("href")).toBe("#/workouts/new");
  });
});

describe("WorkoutEditor", () => {
  it("renders the create form with a required name field and Create button", () => {
    const el = render(<WorkoutEditor id="new" />);
    expect(el.querySelector("h1")?.textContent).toBe("New workout");
    expect(el.querySelector("input[required]")).not.toBeNull();
    const save = Array.from(el.querySelectorAll("button")).find(
      (b) => b.textContent === "Create workout",
    );
    expect(save).not.toBeUndefined();
  });

  it("shows the empty-state note when there are no blocks", () => {
    const el = render(<WorkoutEditor id="new" />);
    expect(el.textContent).toContain("Add at least one block");
  });

  it("renders the two rest inputs", () => {
    const el = render(<WorkoutEditor id="new" />);
    const labels = Array.from(el.querySelectorAll("label")).map((l) => l.textContent ?? "");
    expect(labels.some((t) => t.includes("Rest between exercises"))).toBe(true);
    expect(labels.some((t) => t.includes("Rest between blocks"))).toBe(true);
  });
});
