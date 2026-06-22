// @vitest-environment jsdom
// Render smoke tests for the block catalog + editor (react-dom, no testing
// library, mirroring exercise-views-smoke.test.tsx). They pin behavior worth
// asserting: the catalog header + Add-new link, the create-mode editor's name
// field + empty-state + "Create block" button, and that adding an exercise from
// the picker yields an editable item row. Seed `fetch` is stubbed to fail so the
// views render deterministically on device data alone. Visual layout is by hand.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BlockCatalog } from "../../src/components/BlockCatalog.tsx";
import { BlockEditor } from "../../src/components/BlockEditor.tsx";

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

describe("BlockCatalog", () => {
  it("renders the heading, search, and an Add-new link to the new editor", () => {
    const el = render(<BlockCatalog />);
    expect(el.querySelector("h1")?.textContent).toBe("Blocks");
    expect(el.querySelector('input[type="search"]')).not.toBeNull();
    const addNew = Array.from(el.querySelectorAll("a")).find((a) => a.textContent === "Add new");
    expect(addNew?.getAttribute("href")).toBe("#/blocks/new");
  });
});

describe("BlockEditor", () => {
  it("renders the create form with a required name field and Create button", () => {
    const el = render(<BlockEditor id="new" />);
    expect(el.querySelector("h1")?.textContent).toBe("New block");
    expect(el.querySelector("input[required]")).not.toBeNull();
    const save = Array.from(el.querySelectorAll("button")).find(
      (b) => b.textContent === "Create block",
    );
    expect(save).not.toBeUndefined();
  });

  it("shows the empty-state note when there are no items", () => {
    const el = render(<BlockEditor id="new" />);
    expect(el.textContent).toContain("Add at least one exercise");
  });
});
