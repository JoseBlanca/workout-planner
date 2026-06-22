// Workout catalog view (spec §7.1): a searchable list merging seed + device
// workouts, with seed/device badges, a block count, Add-new, Open, Duplicate (seed
// AND device → a device copy to edit), Remove (device only, confirmation), and a
// Start run action on each workout (navigates to #/run/:id — a placeholder until M6).
// Filtering lives in the pure `workout-filter` helper; this component is thin. Side
// effects (id generation, store writes, navigation) live at the edge here.

import { type ReactNode, useState } from "react";
import { workoutHash } from "../domain/content-hash.ts";
import type { Block, ContentHash, Workout } from "../domain/types.ts";
import { formatRoute } from "../lib/router.ts";
import { storeApi } from "../lib/use-store.ts";
import { uniqueCopyName } from "./duplicate-name.ts";
import { EmptyState } from "./EmptyState.tsx";
import { useWorkouts } from "./use-workouts.ts";
import { filterWorkouts } from "./workout-filter.ts";

/** The reserved workout id that opens the editor in create mode. */
export const NEW_WORKOUT_ID = "new";

/** Build an id → content-hash lookup for the merged blocks (for workout hashing). */
function blockHashLookup(blocks: readonly Block[]): Map<string, ContentHash> {
  return new Map(blocks.map((b) => [b.id, b.contentHash]));
}

function removeDeviceWorkout(id: string): void {
  const current = storeApi.getSnapshot();
  storeApi.setStore({
    ...current,
    workouts: current.workouts.filter((w) => w.id !== id),
  });
}

/**
 * Persist a device copy of `source` under a fresh id; returns the new id (or null).
 * The copy gets a uniquified "(copy …)" name so duplicating twice never produces a
 * content-identical workout that the merge dedups onto the prior copy → dead page.
 */
function duplicateWorkout(
  source: Workout,
  blocks: readonly Block[],
  existingNames: readonly string[],
): string | null {
  const newId = crypto.randomUUID();
  const copy: Workout = {
    ...source,
    id: newId,
    name: uniqueCopyName(source.name, existingNames),
    source: "device",
    blockRefs: [...source.blockRefs],
    createdAt: new Date().toISOString(),
    contentHash: "" as ContentHash,
  };
  const withHash: Workout = { ...copy, contentHash: workoutHash(copy, blockHashLookup(blocks)) };
  const current = storeApi.getSnapshot();
  const result = storeApi.setStore({ ...current, workouts: [...current.workouts, withHash] });
  return result.ok ? newId : null;
}

interface RowProps {
  readonly workout: Workout;
  readonly onRemove: (workout: Workout) => void;
  readonly onDuplicate: (workout: Workout) => void;
}

function WorkoutRow({ workout, onRemove, onDuplicate }: RowProps): ReactNode {
  const count = workout.blockRefs.length;
  return (
    <li className="exercise-row">
      <a
        className="exercise-row__open"
        href={formatRoute({ kind: "workout-detail", id: workout.id })}
      >
        <span className="exercise-row__name">{workout.name}</span>
        <span className="app-shell__note">
          {count} {count === 1 ? "block" : "blocks"}
        </span>
      </a>
      <span className={`badge badge--${workout.source}`}>{workout.source}</span>
      <a className="button" href={formatRoute({ kind: "run", workoutId: workout.id })}>
        Start run
      </a>
      <button type="button" onClick={() => onDuplicate(workout)}>
        Duplicate
      </button>
      {workout.source === "device" ? (
        <button type="button" onClick={() => onRemove(workout)}>
          Remove
        </button>
      ) : null}
    </li>
  );
}

export function WorkoutCatalog(): ReactNode {
  const { workouts, blocks, seedLoaded } = useWorkouts();
  const [query, setQuery] = useState("");

  const nameOf = (id: string): string | undefined => blocks.find((b) => b.id === id)?.name;
  const visible = filterWorkouts(workouts, query, nameOf);

  const handleRemove = (workout: Workout): void => {
    const ok = window.confirm(`Remove "${workout.name}"? This cannot be undone.`);
    if (ok) {
      removeDeviceWorkout(workout.id);
    }
  };

  const handleDuplicate = (workout: Workout): void => {
    const newId = duplicateWorkout(
      workout,
      blocks,
      workouts.map((w) => w.name),
    );
    if (newId !== null) {
      window.location.hash = formatRoute({ kind: "workout-detail", id: newId });
    }
  };

  return (
    <section className="exercise-catalog">
      <header className="exercise-catalog__head">
        <h1>Workouts</h1>
        <a className="button" href={formatRoute({ kind: "workout-detail", id: NEW_WORKOUT_ID })}>
          Add new
        </a>
      </header>

      <div className="exercise-catalog__controls">
        <input
          type="search"
          placeholder="Search workouts by name or block…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search workouts"
        />
      </div>

      {visible.length === 0 ? (
        <EmptyState
          loaded={seedLoaded}
          hasAny={workouts.length > 0}
          loadingLabel="Loading workouts…"
          noMatchLabel="No workouts match your search."
          emptyLabel="No workouts yet. Assemble blocks into a workout you can run."
          createHref={formatRoute({ kind: "workout-detail", id: NEW_WORKOUT_ID })}
          createLabel="Create your first workout"
        />
      ) : (
        <ul className="exercise-catalog__list">
          {visible.map((workout) => (
            <WorkoutRow
              key={workout.id}
              workout={workout}
              onRemove={handleRemove}
              onDuplicate={handleDuplicate}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
