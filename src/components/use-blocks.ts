// Hook exposing the merged block catalog (seed + device) plus the merged exercise
// catalog the editor needs to add items / resolve names / compute block hashes
// (spec §6.1, §7.1, §7.3). Mirrors `use-exercises.ts`: the seed is fetched once via
// `loadSeed` and held in state; device data comes from the reactive `useStore`;
// both are merged with the M1 dedup (`buildCatalog`), which normalizes every
// entity's recursive content hash so blocks reference final exercise ids.

import { useEffect, useMemo, useState } from "react";
import { buildCatalog, loadSeed } from "../data/seed.ts";
import type { Catalog } from "../domain/merge.ts";
import type { Block, Exercise, Workout } from "../domain/types.ts";
import { useStore } from "../lib/use-store.ts";

const EMPTY_SEED: Catalog = { exercises: [], blocks: [], workouts: [] };

/**
 * The merged blocks, the merged exercises (for the editor), the merged workouts
 * (so the catalog can warn which workouts reference a block before removal — spec
 * §7.1 removal safety), and a seed-loaded flag.
 */
export interface BlocksView {
  readonly blocks: readonly Block[];
  readonly exercises: readonly Exercise[];
  readonly workouts: readonly Workout[];
  readonly seedLoaded: boolean;
}

export function useBlocks(): BlocksView {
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

  // Memoize the merge (see use-exercises.ts): `device` is a referentially stable
  // store snapshot and `seed` is loaded once, so the catalog is rebuilt only when
  // device data or the seed actually change, not on every render.
  const merged = useMemo(
    () =>
      buildCatalog(seed, {
        exercises: device.exercises,
        blocks: device.blocks,
        workouts: device.workouts,
      }),
    [seed, device],
  );
  return {
    blocks: merged.blocks,
    exercises: merged.exercises,
    workouts: merged.workouts,
    seedLoaded,
  };
}
