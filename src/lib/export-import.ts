// Pure serialize / parse / validate / merge for the Settings export/import
// (spec §6, §6.1, §7.6, §10[Q10]). The component does the file download/upload and
// IndexedDB image writes at the edge; everything here is pure and unit-tested.
//
// Export envelope: a versioned `ExportFile`. `schemaVersion` lets a future import
// migrate or reject an unknown format. `exportedAt` is INJECTED by the caller (no
// `Date` here) so the functions stay pure. Only `source: "device"` entities are
// written (the user's own, never the repo seed), each carrying its `contentHash`,
// so importing elsewhere dedups against whatever already exists (spec §6.1).
//
// Pasted images: a device exercise already carries
// `image: { kind: "pasted", dataUrl }` (a base64 data URL) in the store, so the
// base64 rides along in the JSON automatically — no extra work. On import the
// dataUrl is preserved verbatim (huge base64 strings are just strings; they never
// crash parsing) and the component re-writes the bytes to IndexedDB at the edge.
//
// Import is robust: malformed JSON, a wrong shape, an unknown schemaVersion, or
// malformed individual entries are all handled without throwing. Each entity is
// validated/normalized (mirroring `data/seed.ts`, but stamped `source: "device"`),
// and its `contentHash` is RECOMPUTED so a hand-edited or stale file still dedups
// correctly. `parseImport` returns a `Catalog` ready to feed to `applyImport`.

import { blockHash, exerciseHash, workoutHash } from "../domain/content-hash.ts";
import { type Catalog, type MergeResult, mergeImport } from "../domain/merge.ts";
import type {
  Block,
  BlockItem,
  ContentHash,
  Exercise,
  ExerciseImage,
  MetricKind,
  SetMetric,
  Workout,
} from "../domain/types.ts";

/**
 * Current export-file format version. Bump when the on-disk shape changes; older
 * files would then migrate in `parseImport`, newer ones are rejected.
 */
export const EXPORT_SCHEMA_VERSION = 1;

/** The versioned, self-describing export envelope written to a JSON file. */
export interface ExportFile {
  readonly schemaVersion: number;
  /** ISO timestamp of when the export was produced (injected by the caller). */
  readonly exportedAt: string;
  readonly exercises: readonly Exercise[];
  readonly blocks: readonly Block[];
  readonly workouts: readonly Workout[];
}

/** Discriminated result of parsing an import file. */
export type ImportParse =
  | { readonly ok: true; readonly catalog: Catalog }
  | { readonly ok: false; readonly error: string };

/**
 * Build an export envelope from the device catalog. ONLY `source: "device"`
 * entities are written (seed templates are reproducible from the repo, never
 * exported). `exportedAt` is injected for purity. Each entity keeps its existing
 * `contentHash`. PURE.
 */
export function buildExport(device: Catalog, exportedAt: string): ExportFile {
  return {
    schemaVersion: EXPORT_SCHEMA_VERSION,
    exportedAt,
    exercises: device.exercises.filter((e) => e.source === "device"),
    blocks: device.blocks.filter((b) => b.source === "device"),
    workouts: device.workouts.filter((w) => w.source === "device"),
  };
}

/** Serialize an export envelope to pretty-printed JSON. */
export function serializeExport(file: ExportFile): string {
  return JSON.stringify(file, null, 2);
}

// --- Validation / normalization (mirrors data/seed.ts, stamping source:device) ---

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
    // A base64 data URL of any size: kept verbatim (just a string).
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

/** A positive integer count (sets / reps), else undefined. */
function asCount(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 ? value : undefined;
}

/** A non-negative integer number of seconds (rest), else undefined. */
function asNonNegativeInt(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined;
}

/**
 * A SetMetric with a valid INTEGER value (reps ≥ 1 or seconds ≥ 1), else undefined.
 * Mirrors the M4 editor invariant so a hand-edited import cannot inject fractional
 * or non-positive metrics that would mis-drive the run expansion (M6).
 */
function asValidSetMetric(value: unknown): SetMetric | undefined {
  const metric = asSetMetric(value);
  if (metric === undefined) {
    return undefined;
  }
  if (metric.kind === "reps") {
    return Number.isInteger(metric.reps) && metric.reps >= 1 ? metric : undefined;
  }
  return Number.isInteger(metric.seconds) && metric.seconds >= 1 ? metric : undefined;
}

const PLACEHOLDER_HASH = "" as ContentHash;

/**
 * Validate one raw exercise into a device Exercise, or `null` if it lacks a usable
 * `id`/`name`. The `contentHash` is filled by the caller (recomputed), so a stale
 * or hand-edited file still dedups correctly. `exactOptionalPropertyTypes` is
 * respected by spreading only present optionals.
 */
function toImportExercise(raw: unknown): Exercise | null {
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
  // Defaults are template prefills, but still enforce the integer/positive
  // invariant: an invalid one is dropped (treated as absent) rather than imported.
  const defaultMetric = asValidSetMetric(raw.defaultMetric);
  const defaultSets = asCount(raw.defaultSets);
  const defaultRestSeconds = asNonNegativeInt(raw.defaultRestSeconds);
  const tags = asTags(raw.tags);

  const draft: Exercise = {
    id,
    name,
    source: "device",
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

/** Validate one raw block item; `null` if its shape/metric is malformed. */
function toImportBlockItem(raw: unknown): BlockItem | null {
  if (!isObject(raw)) {
    return null;
  }
  const { exerciseId } = raw;
  // Enforce the same integer/positive invariant the M4 editor requires, so a
  // hand-edited file can't inject 2.5 sets or negative reps (would break M6 run
  // expansion). An item that violates it is dropped (and a block with no valid
  // item is dropped by the caller).
  const sets = asCount(raw.sets);
  const metric = asValidSetMetric(raw.metric);
  const rest = asNonNegativeInt(raw.restSecondsBetweenSets);
  if (
    typeof exerciseId !== "string" ||
    exerciseId === "" ||
    sets === undefined ||
    metric === undefined ||
    rest === undefined
  ) {
    return null;
  }
  return { exerciseId, sets, metric, restSecondsBetweenSets: rest };
}

/**
 * Validate one raw block into a device Block, or `null` if it lacks a usable
 * `id`/`name` or has no valid items. The `contentHash` is left as a placeholder —
 * `parseImport` recomputes it against the parsed exercise hashes, and `applyImport`
 * recomputes it again against the merged catalog (recursive identity).
 */
function toImportBlock(raw: unknown): Block | null {
  if (!isObject(raw)) {
    return null;
  }
  const { id, name, items } = raw;
  if (typeof id !== "string" || id === "" || typeof name !== "string" || name === "") {
    return null;
  }
  if (!Array.isArray(items)) {
    return null;
  }
  const parsedItems: BlockItem[] = [];
  for (const entry of items) {
    const item = toImportBlockItem(entry);
    if (item !== null) {
      parsedItems.push(item);
    }
  }
  if (parsedItems.length === 0) {
    return null;
  }
  return { id, name, items: parsedItems, source: "device", contentHash: PLACEHOLDER_HASH };
}

/** A deterministic fallback for an import workout missing a createdAt. */
const IMPORT_WORKOUT_CREATED_AT = "1970-01-01T00:00:00.000Z";

/**
 * Validate one raw workout into a device Workout, or `null` if it lacks a usable
 * `id`/`name` or has no valid blockRefs. `createdAt` is metadata (not hashed), kept
 * if present else a fixed default. Rest times default to 0; negatives clamp to 0.
 */
function toImportWorkout(raw: unknown): Workout | null {
  if (!isObject(raw)) {
    return null;
  }
  const { id, name, blockRefs } = raw;
  if (typeof id !== "string" || id === "" || typeof name !== "string" || name === "") {
    return null;
  }
  if (!Array.isArray(blockRefs)) {
    return null;
  }
  const refs = blockRefs.filter((r): r is string => typeof r === "string" && r !== "");
  if (refs.length === 0) {
    return null;
  }
  // Rest times must be whole seconds ≥ 0; an invalid/fractional value defaults to 0.
  const restExercises = asNonNegativeInt(raw.restSecondsBetweenExercises) ?? 0;
  const restBlocks = asNonNegativeInt(raw.restSecondsBetweenBlocks) ?? 0;
  const createdAt = typeof raw.createdAt === "string" ? raw.createdAt : IMPORT_WORKOUT_CREATED_AT;
  return {
    id,
    name,
    blockRefs: refs,
    restSecondsBetweenExercises: restExercises,
    restSecondsBetweenBlocks: restBlocks,
    createdAt,
    source: "device",
    contentHash: PLACEHOLDER_HASH,
  };
}

function parseEntries<T>(raw: unknown, parse: (entry: unknown) => T | null): T[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: T[] = [];
  for (const entry of raw) {
    const parsed = parse(entry);
    if (parsed !== null) {
      result.push(parsed);
    }
  }
  return result;
}

/**
 * Recompute block & workout content hashes against the parsed catalog's own
 * entities so the returned catalog is internally consistent (exercise hashes are
 * already computed in `toImportExercise`). `applyImport` recomputes them again
 * against the merged catalog, but a self-consistent catalog is the right contract.
 */
function normalizeHashes(exercises: Exercise[], blocks: Block[], workouts: Workout[]): Catalog {
  const exHashById = new Map<string, ContentHash>(exercises.map((e) => [e.id, e.contentHash]));
  const hashedBlocks = blocks.map((b) => ({ ...b, contentHash: blockHash(b, exHashById) }));
  const blkHashById = new Map<string, ContentHash>(hashedBlocks.map((b) => [b.id, b.contentHash]));
  const hashedWorkouts = workouts.map((w) => ({ ...w, contentHash: workoutHash(w, blkHashById) }));
  return { exercises, blocks: hashedBlocks, workouts: hashedWorkouts };
}

/**
 * Migration / version policy. Returns `true` if the file's version is one this
 * build can read. A newer version is rejected (the user should update the app); an
 * older version would migrate here as the format evolves. For v1 there is nothing
 * to migrate.
 */
function isReadableVersion(version: number): boolean {
  return version === EXPORT_SCHEMA_VERSION;
}

/**
 * Parse import-file text into a `Catalog` ready to merge, or a specific error.
 * Robust: guards `JSON.parse`, validates the envelope and version, drops malformed
 * entries (mirroring `data/seed.ts`), tolerates missing `blocks`/`workouts` keys
 * (old/partial files), keeps huge base64 image strings verbatim, and recomputes
 * every `contentHash` so a hand-edited/stale file still dedups. Never throws.
 */
export function parseImport(text: string): ImportParse {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "Could not parse the file: it is not valid JSON." };
  }
  if (!isObject(raw)) {
    return { ok: false, error: "Unexpected file contents: expected a JSON object." };
  }
  if (typeof raw.schemaVersion !== "number") {
    return { ok: false, error: "Missing or invalid schemaVersion: not a workout-planner export." };
  }
  if (!isReadableVersion(raw.schemaVersion)) {
    return {
      ok: false,
      error: `Unsupported export version ${raw.schemaVersion} (this app reads version ${EXPORT_SCHEMA_VERSION}). Update the app and try again.`,
    };
  }

  // Missing blocks/workouts keys (old/partial files) parse as empty lists.
  const exercises = parseEntries(raw.exercises, toImportExercise);
  const blocks = parseEntries(raw.blocks, toImportBlock);
  const workouts = parseEntries(raw.workouts, toImportWorkout);

  return { ok: true, catalog: normalizeHashes(exercises, blocks, workouts) };
}

/**
 * Merge a parsed import catalog into the existing device catalog: dedup by content
 * hash and remap references consistently (thin wrapper over the M1 `mergeImport`).
 * Re-importing the same file is a NO-OP (everything dedups). PURE.
 */
export function applyImport(existing: Catalog, incoming: Catalog): MergeResult {
  return mergeImport(existing, incoming);
}
