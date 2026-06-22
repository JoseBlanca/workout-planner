// Content-based identity (spec §6.1). Hashes are recursive through references:
// a block's hash includes its items' child *exercise* content hashes (not ids);
// a workout's hash includes its blocks' content hashes in order.
//
// All hashes are computed over a canonical projection of *content* fields only —
// never `id`, `source`, or the stored `contentHash`.

import { canonicalize, toContentHash } from "../lib/hash.ts";
import {
  assertNever,
  type Block,
  type ContentHash,
  type Exercise,
  type SetMetric,
  type Workout,
} from "./types.ts";

/**
 * Sentinel used when an exercise/block reference cannot be resolved to a child
 * content hash. It is a fixed value so that hashing is deterministic for missing
 * references and distinct from any real base36 cyrb53 hash.
 */
const MISSING_REF = "<<missing>>" as ContentHash;

/** Canonical projection of a SetMetric (stable across metric kinds). */
function metricContent(metric: SetMetric): unknown {
  switch (metric.kind) {
    case "reps":
      return { kind: "reps", reps: metric.reps };
    case "time":
      return { kind: "time", seconds: metric.seconds };
    default:
      return assertNever(metric);
  }
}

/** Canonical projection of an exercise's image reference. */
function imageContent(image: Exercise["image"]): unknown {
  if (image === undefined) {
    return undefined;
  }
  switch (image.kind) {
    case "repo":
      return { kind: "repo", path: image.path };
    case "pasted":
      // hash the dataUrl bytes so two identical pasted images dedup correctly
      return { kind: "pasted", dataUrl: image.dataUrl };
    default:
      return assertNever(image);
  }
}

/**
 * Content hash of an exercise: over its content fields only (name, text, image
 * reference, metric kind, defaults, tags). Excludes id, source and contentHash.
 */
export function exerciseHash(exercise: Exercise): ContentHash {
  const content = {
    name: exercise.name,
    text: exercise.text,
    image: imageContent(exercise.image),
    metricKind: exercise.metricKind,
    defaultMetric:
      exercise.defaultMetric === undefined ? undefined : metricContent(exercise.defaultMetric),
    defaultSets: exercise.defaultSets,
    defaultRestSeconds: exercise.defaultRestSeconds,
    tags: exercise.tags,
  };
  return toContentHash(canonicalize(content));
}

/** Resolve an id to a child content hash, or a deterministic missing sentinel. */
function resolve(
  id: string,
  lookup: ReadonlyMap<string, ContentHash> | ((id: string) => ContentHash | undefined),
): ContentHash {
  const found = typeof lookup === "function" ? lookup(id) : lookup.get(id);
  return found ?? MISSING_REF;
}

/**
 * Content hash of a block: over name + each item's
 * (child exercise content hash + sets + metric + restSecondsBetweenSets), in
 * order. References to exercises are resolved to their content hashes via
 * `exerciseHashById`; an unresolved reference contributes a fixed sentinel so
 * the hash stays deterministic without crashing.
 */
export function blockHash(
  block: Block,
  exerciseHashById: ReadonlyMap<string, ContentHash> | ((id: string) => ContentHash | undefined),
): ContentHash {
  const content = {
    name: block.name,
    items: block.items.map((item) => ({
      exerciseHash: resolve(item.exerciseId, exerciseHashById),
      sets: item.sets,
      metric: metricContent(item.metric),
      restSecondsBetweenSets: item.restSecondsBetweenSets,
    })),
  };
  return toContentHash(canonicalize(content));
}

/**
 * Content hash of a workout: over name + child block content hashes in order +
 * the two rest times. References to blocks are resolved to their content hashes
 * via `blockHashById`; unresolved references contribute the missing sentinel.
 */
export function workoutHash(
  workout: Workout,
  blockHashById: ReadonlyMap<string, ContentHash> | ((id: string) => ContentHash | undefined),
): ContentHash {
  const content = {
    name: workout.name,
    blocks: workout.blockRefs.map((id) => resolve(id, blockHashById)),
    restSecondsBetweenExercises: workout.restSecondsBetweenExercises,
    restSecondsBetweenBlocks: workout.restSecondsBetweenBlocks,
  };
  return toContentHash(canonicalize(content));
}
