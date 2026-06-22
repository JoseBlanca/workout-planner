// Seed catalog: load the repo-shipped exercises/blocks/workouts and merge them
// with device data (spec §6, §6.1, §7.1).
//
// Design:
//  - Authored JSON does NOT hand-maintain contentHashes. `parseSeedExercises`
//    validates each entry's shape and recomputes its `contentHash` via the M1
//    `exerciseHash`, so the JSON author only writes content fields.
//  - `buildCatalog(seed, device)` is a PURE merge (M1 `mergeCatalog`) that
//    normalizes every entity's hash; seed is merged first so identical device
//    entries dedup onto the seed item.
//  - `loadSeed()` is the thin async boundary: it fetches the three JSON files
//    under `import.meta.env.BASE_URL` (so the `/workout-planner/` Pages base
//    works), parses them, and NEVER throws — any fetch/parse failure yields an
//    empty seed catalog so the app still runs on device data alone.
//
// Blocks/workouts seeds are empty stubs in M3; their templates land in M4/M5, so
// parsing is intentionally minimal here (validated arrays, ignored if malformed).

import { exerciseHash } from "../domain/content-hash.ts";
import { type Catalog, mergeCatalog } from "../domain/merge.ts";
import type { Exercise, ExerciseImage, MetricKind, SetMetric } from "../domain/types.ts";

const PLACEHOLDER_HASH = "" as Exercise["contentHash"];

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asMetricKind(value: unknown): MetricKind | undefined {
  return value === "reps" || value === "time" ? value : undefined;
}

function asSetMetric(value: unknown): SetMetric | undefined {
  if (!isObject(value)) {
    return undefined;
  }
  if (value.kind === "reps" && typeof value.reps === "number") {
    return { kind: "reps", reps: value.reps };
  }
  if (value.kind === "time" && typeof value.seconds === "number") {
    return { kind: "time", seconds: value.seconds };
  }
  return undefined;
}

function asImage(value: unknown): ExerciseImage | undefined {
  if (!isObject(value)) {
    return undefined;
  }
  if (value.kind === "repo" && typeof value.path === "string") {
    return { kind: "repo", path: value.path };
  }
  if (value.kind === "pasted" && typeof value.dataUrl === "string") {
    return { kind: "pasted", dataUrl: value.dataUrl };
  }
  return undefined;
}

function asTags(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const tags = value.filter((t): t is string => typeof t === "string");
  return tags.length > 0 ? tags : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/**
 * Build one seed Exercise from a raw JSON record, or `null` if it lacks the only
 * required field (a non-empty `name`) or has no usable `id`. `exactOptionalProperty
 * Types` is respected by only spreading present optionals. The contentHash is
 * recomputed so authored JSON need not carry it.
 */
function toSeedExercise(raw: unknown): Exercise | null {
  if (!isObject(raw)) {
    return null;
  }
  const { id, name } = raw;
  if (typeof id !== "string" || id === "" || typeof name !== "string" || name === "") {
    return null;
  }
  const text = typeof raw.text === "string" ? raw.text : undefined;
  const image = asImage(raw.image);
  const metricKind = asMetricKind(raw.metricKind);
  const defaultMetric = asSetMetric(raw.defaultMetric);
  const defaultSets = asNumber(raw.defaultSets);
  const defaultRestSeconds = asNumber(raw.defaultRestSeconds);
  const tags = asTags(raw.tags);

  const draft: Exercise = {
    id,
    name,
    source: "seed",
    contentHash: PLACEHOLDER_HASH,
    ...(text !== undefined ? { text } : {}),
    ...(image !== undefined ? { image } : {}),
    ...(metricKind !== undefined ? { metricKind } : {}),
    ...(defaultMetric !== undefined ? { defaultMetric } : {}),
    ...(defaultSets !== undefined ? { defaultSets } : {}),
    ...(defaultRestSeconds !== undefined ? { defaultRestSeconds } : {}),
    ...(tags !== undefined ? { tags } : {}),
  };
  return { ...draft, contentHash: exerciseHash(draft) };
}

/**
 * Validate raw fetched JSON into seed Exercises. Non-array input yields `[]`;
 * malformed entries are skipped. Each result is stamped `source: "seed"` with a
 * freshly computed `contentHash`. Never throws.
 */
export function parseSeedExercises(raw: unknown): Exercise[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: Exercise[] = [];
  for (const entry of raw) {
    const exercise = toSeedExercise(entry);
    if (exercise !== null) {
      result.push(exercise);
    }
  }
  return result;
}

/**
 * Merge a seed catalog with the device catalog, deduping by content hash and
 * normalizing every entity's contentHash (M1 `mergeCatalog`). Pure: inputs are
 * not mutated. Seed is merged first so an identical device entity dedups onto it.
 */
export function buildCatalog(seed: Catalog, device: Catalog): Catalog {
  return mergeCatalog(seed, device).catalog;
}

/** Join the app base URL with a public-relative path, avoiding a double slash. */
function withBase(path: string): string {
  const base = import.meta.env.BASE_URL;
  const left = base.endsWith("/") ? base.slice(0, -1) : base;
  const right = path.startsWith("/") ? path.slice(1) : path;
  return `${left}/${right}`;
}

async function fetchJson(path: string): Promise<unknown> {
  const response = await fetch(withBase(path));
  if (!response.ok) {
    throw new Error(`Failed to fetch ${path}: ${response.status}`);
  }
  return response.json();
}

/**
 * Fetch the repo-shipped seed catalog. On ANY fetch/parse failure returns an
 * empty seed catalog (never throws) so the app still works on device data.
 * Blocks/workouts seeds are validated only as arrays in M3 (templates land later).
 */
export async function loadSeed(): Promise<Catalog> {
  try {
    const rawExercises = await fetchJson("exercises/exercises.json");
    return {
      exercises: parseSeedExercises(rawExercises),
      blocks: [],
      workouts: [],
    };
  } catch {
    return { exercises: [], blocks: [], workouts: [] };
  }
}
