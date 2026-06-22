// Hook that exposes the merged exercise catalog (seed + device) to the views.
//
// The seed is fetched once (async boundary, `loadSeed`) and held in state; the
// device data comes from the reactive `useStore`. They are merged with the M1
// dedup so identical device/seed exercises collapse, with seed taking precedence.
//
// Image rehydration (spec §6.1): pasted device images are stored in IndexedDB on
// save and embedded in the device store's `image.dataUrl` in memory, so the
// catalog/detail can display the currently-loaded exercise's image directly. A
// full reload-from-IndexedDB rehydration pass is deferred (M7 export/import era).

import { useEffect, useMemo, useState } from "react";
import { buildCatalog, loadSeed } from "../data/seed.ts";
import type { Catalog } from "../domain/merge.ts";
import type { Exercise } from "../domain/types.ts";
import { useStore } from "../lib/use-store.ts";

const EMPTY_SEED: Catalog = { exercises: [], blocks: [], workouts: [] };

/** The merged exercise list, the device-only list, and a seed-loaded flag. */
export interface ExercisesView {
  readonly exercises: readonly Exercise[];
  readonly seedLoaded: boolean;
}

export function useExercises(): ExercisesView {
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

  // Memoize the merge so it doesn't re-hash the whole catalog (and mint new array
  // identities, defeating downstream useMemo) on every render. `device` is the
  // store snapshot — referentially STABLE via useSyncExternalStore until the data
  // actually changes — and `seed` is loaded once into state, so keying on both
  // recomputes exactly when (and only when) device data or the seed change.
  const merged = useMemo(
    () =>
      buildCatalog(seed, {
        exercises: device.exercises,
        blocks: device.blocks,
        workouts: device.workouts,
      }),
    [seed, device],
  );
  return { exercises: merged.exercises, seedLoaded };
}
