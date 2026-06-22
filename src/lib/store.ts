// Typed `localStorage` persistence layer with a versioned schema (spec §3, §6).
//
// Only DEVICE data lives here: user-created exercise *meta*, blocks, workouts and
// the current run. Pasted image bytes live in IndexedDB (see `image-store.ts`),
// not in this JSON payload.
//
// Reads NEVER throw: corrupt JSON, a wrong shape, or an unknown schema version all
// resolve to a safe empty default with a `recovered` flag. Writes return a
// discriminated result so a quota/security error becomes data, not an exception.
//
// The `Storage` is injected (defaulting to the browser `localStorage`) so tests
// can drive an in-memory fake with no real browser.

import type { Block, Exercise, Workout, WorkoutRun } from "../domain/types.ts";

/** The localStorage key under which the whole device store is persisted. */
export const STORE_KEY = "workout-planner/store";

/** Current persisted schema version. Bump when the persisted shape changes. */
export const CURRENT_SCHEMA_VERSION = 1;

/** The full device-data shape persisted to localStorage. */
export interface PersistedStore {
  readonly schemaVersion: number;
  readonly exercises: readonly Exercise[];
  readonly blocks: readonly Block[];
  readonly workouts: readonly Workout[];
  readonly currentRun: WorkoutRun | null;
}

/** A safe empty store, used as the initial state and the recovery fallback. */
export const DEFAULT_STORE: PersistedStore = {
  schemaVersion: CURRENT_SCHEMA_VERSION,
  exercises: [],
  blocks: [],
  workouts: [],
  currentRun: null,
};

/** Result of a load: the data plus whether we had to recover from a bad read. */
export interface LoadResult {
  readonly data: PersistedStore;
  /** True when stored data was missing-shaped/corrupt/unknown and was reset. */
  readonly recovered: boolean;
}

/** Result of a save: never throws on quota/security errors. */
export type SaveResult = { readonly ok: true } | { readonly ok: false; readonly error: string };

function resolveStorage(storage?: Storage): Storage | null {
  if (storage) {
    return storage;
  }
  try {
    return globalThis.localStorage ?? null;
  } catch {
    // Accessing localStorage can throw in some sandboxed/secure contexts.
    return null;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Structural guard for the *current* persisted shape. Deliberately shallow: it
 * checks the top-level container so a wrong shape is rejected; element validity is
 * the domain layer's concern, and bad elements are tolerated rather than fatal.
 */
function isPersistedStore(value: unknown): value is PersistedStore {
  if (!isPlainObject(value)) {
    return false;
  }
  return (
    typeof value.schemaVersion === "number" &&
    Array.isArray(value.exercises) &&
    Array.isArray(value.blocks) &&
    Array.isArray(value.workouts) &&
    (value.currentRun === null || isPlainObject(value.currentRun))
  );
}

/**
 * Migration seam: transform a parsed payload from an older schema version into the
 * current shape. Returns `null` when the version is unknown/newer than we
 * understand, so the caller can recover to the default.
 *
 * The v0 -> v1 path is identity-on-content for now (v0 and v1 share the same
 * fields); the seam is real and tested so future migrations slot in here.
 */
export function migrate(raw: unknown, fromVersion: number): PersistedStore | null {
  if (fromVersion > CURRENT_SCHEMA_VERSION) {
    return null; // unknown / newer than this build understands
  }
  if (!isPlainObject(raw)) {
    return null;
  }
  // Stepwise migration. As versions are added, transform raw here before validating.
  // v0 -> v1: same fields, just stamp the current version.
  const stamped = { ...raw, schemaVersion: CURRENT_SCHEMA_VERSION };
  return isPersistedStore(stamped) ? stamped : null;
}

/** Load the device store. Never throws; recovers to the default on any bad read. */
export function load(storage?: Storage): LoadResult {
  const store = resolveStorage(storage);
  if (!store) {
    return { data: DEFAULT_STORE, recovered: false };
  }

  let raw: string | null;
  try {
    raw = store.getItem(STORE_KEY);
  } catch {
    return { data: DEFAULT_STORE, recovered: true };
  }
  if (raw === null) {
    return { data: DEFAULT_STORE, recovered: false };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { data: DEFAULT_STORE, recovered: true };
  }

  if (!isPlainObject(parsed) || typeof parsed.schemaVersion !== "number") {
    return { data: DEFAULT_STORE, recovered: true };
  }

  if (parsed.schemaVersion === CURRENT_SCHEMA_VERSION && isPersistedStore(parsed)) {
    return { data: parsed, recovered: false };
  }

  const migrated = migrate(parsed, parsed.schemaVersion);
  if (migrated === null) {
    return { data: DEFAULT_STORE, recovered: true };
  }
  return { data: migrated, recovered: false };
}

/** Save the device store. Returns a discriminated result; never throws on quota. */
export function save(data: PersistedStore, storage?: Storage): SaveResult {
  const store = resolveStorage(storage);
  if (!store) {
    return { ok: false, error: "No storage backend available" };
  }
  try {
    store.setItem(STORE_KEY, JSON.stringify(data));
    return { ok: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, error: message };
  }
}
