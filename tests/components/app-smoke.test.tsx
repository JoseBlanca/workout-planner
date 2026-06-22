// @vitest-environment jsdom
// Lightweight render smoke test for the App shell using react-dom (no extra deps):
// it asserts the nav links and the route-switched placeholder for a given hash.

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../src/components/App.tsx";

let container: HTMLDivElement | null = null;

function mountAt(hash: string): HTMLElement {
  window.location.hash = hash;
  container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(<App />);
  });
  return container;
}

afterEach(() => {
  container?.remove();
  container = null;
});

describe("App shell", () => {
  it("renders the four top-nav links", () => {
    const el = mountAt("#/exercises");
    const labels = Array.from(el.querySelectorAll("nav a")).map((a) => a.textContent);
    expect(labels).toEqual(["Exercises", "Blocks", "Workouts", "Settings"]);
  });

  it("route-switches on the hash: settings", () => {
    const el = mountAt("#/settings");
    expect(el.querySelector("main h1")?.textContent).toBe("Settings");
  });

  it("renders the run placeholder with the workout id", () => {
    // Workouts now render the real catalog/editor (M5); the run view stays a
    // placeholder until M6, and "Start run" navigates here.
    const el = mountAt("#/run/w1");
    expect(el.querySelector("main h1")?.textContent).toBe("Run: w1");
  });

  it("falls back to the default view for an unknown hash", () => {
    const el = mountAt("#/totally-unknown");
    expect(el.querySelector("main h1")?.textContent).toBe("Exercises");
  });
});
