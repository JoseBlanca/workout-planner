// Hook exposing the merged workout catalog (seed + device) plus the merged block
// catalog the editor needs to add/resolve blockRefs and compute workout hashes, and
// the merged exercises for expanding a block to its exercises in the detail view
// (spec §6.1, §7.1, §7.4). Mirrors `use-blocks.ts`: the seed is fetched once via
// `loadSeed` and held in state; device data comes from the reactive `useStore`;
// both are merged with the M1 dedup (`buildCatalog`), which normalizes every
// entity's recursive content hash so workouts reference final block ids and the
// workout hashes resolve recursively through the blocks' content hashes.

import { useEffect, useState } from "react";
import { buildCatalog, loadSeed } from "../data/seed.ts";
import type { Catalog } from "../domain/merge.ts";
import type { Block, Exercise, Workout } from "../domain/types.ts";
import { useStore } from "../lib/use-store.ts";

const EMPTY_SEED: Catalog = { exercises: [], blocks: [], workouts: [] };

/** The merged workouts, blocks and exercises (for the editor/detail), + a seed flag. */
export interface WorkoutsView {
  readonly workouts: readonly Workout[];
  readonly blocks: readonly Block[];
  readonly exercises: readonly Exercise[];
  readonly seedLoaded: boolean;
}

export function useWorkouts(): WorkoutsView {
  const device = useStore();
  const [seed, setSeed] = useState<Catalog>(EMPTY_SEED);
  const [seedLoaded, setSeedLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadSeed().then((loaded) => {
      if (!cancelled) {
        setSeed(loaded);
        setSeedLoaded(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const deviceCatalog: Catalog = {
    exercises: device.exercises,
    blocks: device.blocks,
    workouts: device.workouts,
  };
  const merged = buildCatalog(seed, deviceCatalog);
  return {
    workouts: merged.workouts,
    blocks: merged.blocks,
    exercises: merged.exercises,
    seedLoaded,
  };
}
