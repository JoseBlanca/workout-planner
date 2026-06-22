// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { CURRENT_SCHEMA_VERSION, DEFAULT_STORE, load } from "../../src/lib/store.ts";
import { createStoreApi } from "../../src/lib/use-store.ts";
import { createFakeStorage } from "../fakes/storage.ts";

describe("createStoreApi", () => {
  it("getSnapshot returns the default store initially", () => {
    const api = createStoreApi(createFakeStorage());
    expect(api.getSnapshot()).toEqual(DEFAULT_STORE);
  });

  it("returns a stable snapshot reference between unchanged reads", () => {
    const api = createStoreApi(createFakeStorage());
    expect(api.getSnapshot()).toBe(api.getSnapshot());
  });

  it("setStore persists and updates the snapshot", () => {
    const storage = createFakeStorage();
    const api = createStoreApi(storage);
    const next = { ...DEFAULT_STORE, schemaVersion: CURRENT_SCHEMA_VERSION };
    const result = api.setStore(next);
    expect(result.ok).toBe(true);
    expect(api.getSnapshot()).toEqual(next);
    // Persisted to the backing storage too.
    expect(load(storage).data).toEqual(next);
  });

  it("notifies subscribers when the store changes", () => {
    const api = createStoreApi(createFakeStorage());
    const listener = vi.fn();
    const unsubscribe = api.subscribe(listener);
    api.setStore({ ...DEFAULT_STORE });
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    api.setStore({ ...DEFAULT_STORE });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("does not change the snapshot when a save fails", () => {
    const storage = createFakeStorage({ failOnSet: new Error("QuotaExceededError") });
    const api = createStoreApi(storage);
    const before = api.getSnapshot();
    const result = api.setStore({ ...DEFAULT_STORE, currentRun: null });
    expect(result.ok).toBe(false);
    expect(api.getSnapshot()).toBe(before);
  });

  it("refreshes the snapshot on a cross-tab storage event", () => {
    const storage = createFakeStorage();
    const api = createStoreApi(storage);
    const listener = vi.fn();
    api.subscribe(listener);
    // Simulate another tab having written new data.
    storage.setItem(
      "workout-planner/store",
      JSON.stringify({ ...DEFAULT_STORE, schemaVersion: CURRENT_SCHEMA_VERSION }),
    );
    window.dispatchEvent(new StorageEvent("storage", { key: "workout-planner/store" }));
    expect(listener).toHaveBeenCalled();
  });
});
