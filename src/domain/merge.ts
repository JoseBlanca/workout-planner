// Merge / dedup for seeding and import (spec §6.1).
//
// A catalog is the trio { exercises, blocks, workouts }. Because blocks reference
// exercises and workouts reference blocks, dedup must flow bottom-up so that
// reference remapping and child-hash-dependent hashes stay consistent:
//
//   1. dedup exercises by contentHash -> build exercise id remap
//   2. apply remap to incoming block items, recompute block hashes
//   3. dedup blocks by contentHash -> build block id remap
//   4. apply remap to incoming workout blockRefs, recompute workout hashes
//   5. dedup workouts by contentHash
//
// Dedup rule: if an incoming entity has the same contentHash as one already in
// the catalog, SKIP the incoming one and remap references from the incoming id
// to the existing id. Re-importing is therefore a no-op.
//
// Unresolved references: if a block item / workout blockRef points at an id that
// exists in neither the merged-existing nor incoming sets, the entity is KEPT
// (not dropped, no throw) with its original ref, and the dangling reference is
// reported in `result.unresolved` for the UI to surface later (M7).

import { blockHash, exerciseHash, workoutHash } from "./content-hash.ts";
import type { Block, ContentHash, Exercise, Workout } from "./types.ts";

export interface Catalog {
  readonly exercises: readonly Exercise[];
  readonly blocks: readonly Block[];
  readonly workouts: readonly Workout[];
}

/** Per-entity-type tally of what happened during a merge. */
export interface MergeCounts {
  readonly added: number;
  readonly deduped: number;
}

/** A reference that could not be resolved to any known entity. */
export interface UnresolvedRef {
  readonly from: "block" | "workout";
  readonly entityId: string;
  readonly refKind: "exercise" | "block";
  readonly missingId: string;
}

export interface MergeResult {
  readonly catalog: Catalog;
  readonly exercises: MergeCounts;
  readonly blocks: MergeCounts;
  readonly workouts: MergeCounts;
  readonly unresolved: readonly UnresolvedRef[];
}

const EMPTY_CATALOG: Catalog = { exercises: [], blocks: [], workouts: [] };

/** Outcome of deduping one list of entities against the existing ones. */
interface DedupOutcome<T> {
  readonly merged: T[];
  /** incoming id -> the id it should now resolve to (existing or itself). */
  readonly idRemap: Map<string, string>;
  readonly counts: MergeCounts;
}

/**
 * Pick an id for a genuinely-new entity that does not collide with one already
 * in use. The catalog dedups by *content*, so two different-content entities may
 * legitimately arrive with the same id (e.g. a slug reused across exports); they
 * must not share an id in the merged catalog, or the `id -> child hash` lookups
 * built downstream would collapse and corrupt hashing. The derived id is
 * deterministic (suffixed with the content hash) so re-imports stay idempotent.
 */
function freeId(id: string, hash: ContentHash, usedIds: ReadonlySet<string>): string {
  if (!usedIds.has(id)) {
    return id;
  }
  let candidate = `${id}#${hash}`;
  let n = 1;
  while (usedIds.has(candidate)) {
    candidate = `${id}#${hash}-${n}`;
    n++;
  }
  return candidate;
}

/**
 * Dedup `incoming` against `existing` by content hash.
 * `hashOf` returns the (recomputed) content hash for an entity; `idOf` extracts
 * its id; `rebuild` returns the entity with its final id and content hash applied.
 *
 * Existing entities are kept (their content hash normalized) and never
 * duplicated. An incoming entity whose content hash already exists is skipped and
 * its id remapped to the existing one. An incoming entity with new content but an
 * id that collides with one already in use is added under a fresh unique id.
 */
function dedup<T>(
  existing: readonly T[],
  incoming: readonly T[],
  idOf: (entity: T) => string,
  hashOf: (entity: T) => ContentHash,
  rebuild: (entity: T, id: string, hash: ContentHash) => T,
): DedupOutcome<T> {
  const byHash = new Map<ContentHash, string>();
  const usedIds = new Set<string>();
  const merged: T[] = [];
  for (const entity of existing) {
    const id = idOf(entity);
    const hash = hashOf(entity);
    byHash.set(hash, id);
    usedIds.add(id);
    merged.push(rebuild(entity, id, hash));
  }

  const idRemap = new Map<string, string>();
  let added = 0;
  let deduped = 0;

  for (const entity of incoming) {
    const id = idOf(entity);
    const hash = hashOf(entity);
    const existingId = byHash.get(hash);
    if (existingId !== undefined) {
      idRemap.set(id, existingId);
      deduped++;
    } else {
      const finalId = freeId(id, hash, usedIds);
      usedIds.add(finalId);
      byHash.set(hash, finalId);
      idRemap.set(id, finalId);
      merged.push(rebuild(entity, finalId, hash));
      added++;
    }
  }

  return { merged, idRemap, counts: { added, deduped } };
}

/** Apply an id remap, leaving unknown ids untouched (handled as unresolved). */
function remapId(id: string, idRemap: ReadonlyMap<string, string>): string {
  return idRemap.get(id) ?? id;
}

/**
 * Merge an `incoming` catalog into `existing`, deduping by content hash and
 * remapping references consistently. Pure: inputs are never mutated.
 */
export function mergeImport(existing: Catalog, incoming: Catalog): MergeResult {
  const unresolved: UnresolvedRef[] = [];

  // 1. Exercises: dedup directly (no child references).
  const exDedup = dedup(
    existing.exercises,
    incoming.exercises,
    (e) => e.id,
    (e) => exerciseHash(e),
    (e, id, hash) => ({ ...e, id, contentHash: hash }),
  );

  // 2. Remap incoming block items' exercise refs, recompute their hashes.
  // Keyed by the *final* (post-dedup, post-rename) ids in the merged catalog.
  const exHashById = new Map<string, ContentHash>(exDedup.merged.map((e) => [e.id, e.contentHash]));
  const remappedIncomingBlocks: Block[] = incoming.blocks.map((blk) => {
    const items = blk.items.map((item) => ({
      ...item,
      exerciseId: remapId(item.exerciseId, exDedup.idRemap),
    }));
    const next: Block = { ...blk, items };
    return { ...next, contentHash: blockHash(next, exHashById) };
  });

  // 3. Dedup blocks (existing hashes recomputed for an apples-to-apples compare).
  const blkDedup = dedup(
    existing.blocks,
    remappedIncomingBlocks,
    (b) => b.id,
    (b) => blockHash(b, exHashById),
    (b, id, hash) => ({ ...b, id, contentHash: hash }),
  );

  // 4. Remap incoming workout blockRefs, recompute their hashes.
  const blkHashById = new Map<string, ContentHash>(
    blkDedup.merged.map((b) => [b.id, b.contentHash]),
  );
  const remappedIncomingWorkouts: Workout[] = incoming.workouts.map((wk) => {
    const blockRefs = wk.blockRefs.map((ref) => remapId(ref, blkDedup.idRemap));
    const next: Workout = { ...wk, blockRefs };
    return { ...next, contentHash: workoutHash(next, blkHashById) };
  });

  // 5. Dedup workouts.
  const wkDedup = dedup(
    existing.workouts,
    remappedIncomingWorkouts,
    (w) => w.id,
    (w) => workoutHash(w, blkHashById),
    (w, id, hash) => ({ ...w, id, contentHash: hash }),
  );

  // Detect unresolved references across the final merged catalog.
  const knownExerciseIds = new Set(exDedup.merged.map((e) => e.id));
  for (const blk of blkDedup.merged) {
    for (const item of blk.items) {
      if (!knownExerciseIds.has(item.exerciseId)) {
        unresolved.push({
          from: "block",
          entityId: blk.id,
          refKind: "exercise",
          missingId: item.exerciseId,
        });
      }
    }
  }
  const knownBlockIds = new Set(blkDedup.merged.map((b) => b.id));
  for (const wk of wkDedup.merged) {
    for (const ref of wk.blockRefs) {
      if (!knownBlockIds.has(ref)) {
        unresolved.push({
          from: "workout",
          entityId: wk.id,
          refKind: "block",
          missingId: ref,
        });
      }
    }
  }

  return {
    catalog: {
      exercises: exDedup.merged,
      blocks: blkDedup.merged,
      workouts: wkDedup.merged,
    },
    exercises: exDedup.counts,
    blocks: blkDedup.counts,
    workouts: wkDedup.counts,
    unresolved,
  };
}

/**
 * Fold any number of catalog sources into one, deduping at each step.
 * With no sources, returns an empty catalog. Counts are accumulated across folds.
 */
export function mergeCatalog(...sources: readonly Catalog[]): MergeResult {
  let acc: Catalog = EMPTY_CATALOG;
  const exercises = { added: 0, deduped: 0 };
  const blocks = { added: 0, deduped: 0 };
  const workouts = { added: 0, deduped: 0 };
  const unresolved: UnresolvedRef[] = [];

  for (const source of sources) {
    const step = mergeImport(acc, source);
    acc = step.catalog;
    exercises.added += step.exercises.added;
    exercises.deduped += step.exercises.deduped;
    blocks.added += step.blocks.added;
    blocks.deduped += step.blocks.deduped;
    workouts.added += step.workouts.added;
    workouts.deduped += step.workouts.deduped;
  }

  // Report unresolved refs from the final accumulated catalog only.
  const final = mergeImport(acc, EMPTY_CATALOG);
  unresolved.push(...final.unresolved);

  return { catalog: acc, exercises, blocks, workouts, unresolved };
}
