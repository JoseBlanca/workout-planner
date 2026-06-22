// `useSyncExternalStore`-based subscription over the localStorage layer so views
// re-render when device data changes (spec §7; skill: state that outlives the
// component lives in the storage layer and is subscribed to, not copied).
//
// The heavy logic stays in `store.ts`. This module keeps an in-memory cached
// snapshot, notifies on save, and listens to the cross-tab `storage` event.

import { useSyncExternalStore } from "react";
import { load, type PersistedStore, type SaveResult, STORE_KEY, save } from "./store.ts";

/** The external-store API consumed by `useStore` and unit tests. */
export interface StoreApi {
  /** Current cached snapshot. Stable reference until the store changes. */
  getSnapshot(): PersistedStore;
  /** Subscribe to changes; returns an unsubscribe function. */
  subscribe(listener: () => void): () => void;
  /** Persist a new store; on success updates the snapshot and notifies. */
  setStore(next: PersistedStore): SaveResult;
}

/**
 * Build a store API over the given `Storage` (default: browser localStorage). The
 * snapshot reference is only replaced when the data actually changes, so
 * `useSyncExternalStore` does not loop.
 */
export function createStoreApi(storage?: Storage): StoreApi {
  let snapshot: PersistedStore = load(storage).data;
  const listeners = new Set<() => void>();

  const notify = (): void => {
    for (const listener of listeners) {
      listener();
    }
  };

  const refresh = (): void => {
    snapshot = load(storage).data;
    notify();
  };

  const onStorage = (event: StorageEvent): void => {
    if (event.key === null || event.key === STORE_KEY) {
      refresh();
    }
  };

  return {
    getSnapshot(): PersistedStore {
      return snapshot;
    },
    subscribe(listener: () => void): () => void {
      if (listeners.size === 0 && typeof window !== "undefined") {
        window.addEventListener("storage", onStorage);
      }
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && typeof window !== "undefined") {
          window.removeEventListener("storage", onStorage);
        }
      };
    },
    setStore(next: PersistedStore): SaveResult {
      const result = save(next, storage);
      if (result.ok) {
        snapshot = next;
        notify();
      }
      return result;
    },
  };
}

/** The app-wide store, backed by the browser's localStorage. */
export const storeApi: StoreApi = createStoreApi();

/** Subscribe a component to the device store; re-renders on change. */
export function useStore(): PersistedStore {
  return useSyncExternalStore(storeApi.subscribe, storeApi.getSnapshot, storeApi.getSnapshot);
}
