// @vitest-environment jsdom
// Render smoke tests for the exercise catalog + editor (react-dom, no testing
// library, mirroring app-smoke.test.tsx). They assert behavior worth pinning:
// the catalog header + Add-new link, and that the editor shows a name field and a
// live markdown preview that escapes input. Seed `fetch` is stubbed so the views
// render deterministically without the network. Visual layout is verified by hand.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExerciseCatalog } from "../../src/components/ExerciseCatalog.tsx";
import { ExerciseEditor } from "../../src/components/ExerciseEditor.tsx";

let container: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(() => {
  // No seed file in jsdom: make fetch fail so loadSeed returns an empty catalog.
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

describe("ExerciseCatalog", () => {
  it("renders the heading, search, and an Add-new link to the new editor", () => {
    const el = render(<ExerciseCatalog />);
    expect(el.querySelector("h1")?.textContent).toBe("Exercises");
    expect(el.querySelector('input[type="search"]')).not.toBeNull();
    const addNew = Array.from(el.querySelectorAll("a")).find((a) => a.textContent === "Add new");
    expect(addNew?.getAttribute("href")).toBe("#/exercises/new");
  });
});

describe("ExerciseEditor", () => {
  it("renders the create form with a required name field", () => {
    const el = render(<ExerciseEditor id="new" />);
    expect(el.querySelector("h1")?.textContent).toBe("New exercise");
    const name = el.querySelector("input[required]") as HTMLInputElement | null;
    expect(name).not.toBeNull();
    const save = Array.from(el.querySelectorAll("button")).find(
      (b) => b.textContent === "Save as new exercise",
    );
    expect(save).not.toBeUndefined();
  });

  it("shows a live, XSS-escaped markdown preview when text is entered", () => {
    const el = render(<ExerciseEditor id="new" />);
    const textarea = el.querySelector("textarea") as HTMLTextAreaElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    act(() => {
      setter?.call(textarea, "**bold** <script>x</script>");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const preview = el.querySelector(".exercise-editor__preview div");
    expect(preview?.innerHTML).toContain("<strong>bold</strong>");
    expect(preview?.innerHTML).not.toContain("<script>");
    expect(preview?.innerHTML).toContain("&lt;script&gt;");
  });
});
