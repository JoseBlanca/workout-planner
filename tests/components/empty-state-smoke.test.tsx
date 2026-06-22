// @vitest-environment jsdom
// Render smoke test for the shared EmptyState (M8 empty/edge-state UX). Pins the
// three branches: loading, no-match (has items), and genuinely-empty (shows the
// create action). Visual styling is verified by hand.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { EmptyState } from "../../src/components/EmptyState.tsx";

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function render(node: React.ReactNode): HTMLElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(node));
  return container;
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

const base = {
  loadingLabel: "Loading…",
  noMatchLabel: "No match.",
  emptyLabel: "Nothing yet.",
  createHref: "#/exercises/new",
  createLabel: "Create one",
} as const;

describe("EmptyState", () => {
  it("shows the loading label before the seed has loaded", () => {
    const el = render(<EmptyState loaded={false} hasAny={false} {...base} />);
    expect(el.textContent).toContain("Loading…");
    expect(el.querySelector("a")).toBeNull();
  });

  it("shows the no-match label when there are items but none match", () => {
    const el = render(<EmptyState loaded={true} hasAny={true} {...base} />);
    expect(el.textContent).toContain("No match.");
    expect(el.querySelector("a")).toBeNull();
  });

  it("shows the empty prompt + a create action when the catalog is empty", () => {
    const el = render(<EmptyState loaded={true} hasAny={false} {...base} />);
    expect(el.textContent).toContain("Nothing yet.");
    const link = el.querySelector("a");
    expect(link?.getAttribute("href")).toBe("#/exercises/new");
    expect(link?.textContent).toBe("Create one");
  });
});
