// @vitest-environment jsdom
// Smoke test for the Settings view via react-dom (no testing-library). It asserts
// the three actions (Export button, Import file input, Clear button) and the
// version line render. The real file DOWNLOAD, file-picker UPLOAD and the
// window.confirm clear flow are verified MANUALLY (noted in the M7 summary).

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../src/components/App.tsx";
import { storeApi } from "../../src/lib/use-store.ts";
import { createFakeStorage } from "../fakes/storage.ts";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("localStorage", createFakeStorage());
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.reject(new Error("no network in test"))),
  );
  storeApi.setStore({
    schemaVersion: 1,
    exercises: [],
    blocks: [],
    workouts: [],
    currentRun: null,
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  vi.unstubAllGlobals();
});

function mount(hash: string): HTMLElement {
  window.location.hash = hash;
  act(() => {
    root.render(<App />);
  });
  return container;
}

function buttonLabels(el: HTMLElement): string[] {
  return Array.from(el.querySelectorAll("button")).map((b) => b.textContent?.trim() ?? "");
}

describe("Settings view", () => {
  it("renders the three actions and the version line", () => {
    const el = mount("#/settings");
    expect(el.querySelector("main h1")?.textContent).toBe("Settings");

    const labels = buttonLabels(el);
    expect(labels).toContain("Export to JSON");
    expect(labels).toContain("Clear device data");

    const fileInput = el.querySelector<HTMLInputElement>("input[type=file]");
    expect(fileInput).not.toBeNull();
    expect(fileInput?.getAttribute("accept")).toBe("application/json");

    const about = el.querySelector(".settings__about")?.textContent ?? "";
    expect(about).toContain("Workout Planner v");
  });
});
