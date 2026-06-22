// Exercise catalog view (spec §7.1): a searchable list merging seed + device
// exercises, with a tag filter, seed/device badges, Add-new, Open, and Remove
// (device only, with confirmation). Filtering lives in the pure `exercise-filter`
// helper; this component is thin.

import { type ReactNode, useState } from "react";
import type { Exercise } from "../domain/types.ts";
import { formatRoute } from "../lib/router.ts";
import { storeApi } from "../lib/use-store.ts";
import { blocksReferencing } from "./block-references.ts";
import { EmptyState } from "./EmptyState.tsx";
import { allTags, filterExercises } from "./exercise-filter.ts";
import { useBlocks } from "./use-blocks.ts";
import { useExercises } from "./use-exercises.ts";

/** The reserved exercise id that opens the editor in create mode. */
export const NEW_EXERCISE_ID = "new";

function thumbnail(exercise: Exercise): ReactNode {
  if (exercise.image === undefined) {
    return <span className="exercise-row__thumb exercise-row__thumb--empty" aria-hidden="true" />;
  }
  const src =
    exercise.image.kind === "repo"
      ? `${import.meta.env.BASE_URL}${exercise.image.path}`
      : exercise.image.dataUrl;
  return <img className="exercise-row__thumb" src={src} alt="" />;
}

function removeDeviceExercise(id: string): void {
  const current = storeApi.getSnapshot();
  storeApi.setStore({
    ...current,
    exercises: current.exercises.filter((e) => e.id !== id),
  });
}

interface RowProps {
  readonly exercise: Exercise;
  readonly onRemove: (exercise: Exercise) => void;
}

function ExerciseRow({ exercise, onRemove }: RowProps): ReactNode {
  return (
    <li className="exercise-row">
      <a
        className="exercise-row__open"
        href={formatRoute({ kind: "exercise-detail", id: exercise.id })}
      >
        {thumbnail(exercise)}
        <span className="exercise-row__name">{exercise.name}</span>
      </a>
      <span className={`badge badge--${exercise.source}`}>{exercise.source}</span>
      {exercise.source === "device" ? (
        <button type="button" onClick={() => onRemove(exercise)}>
          Remove
        </button>
      ) : null}
    </li>
  );
}

export function ExerciseCatalog(): ReactNode {
  const { exercises, seedLoaded } = useExercises();
  const { blocks } = useBlocks();
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState<string | null>(null);

  const tags = allTags(exercises);
  const visible = filterExercises(exercises, query, tag);

  // Removal safety (spec §7.1): device items only. If any block (seed or device)
  // still references this exercise, warn and list the affected blocks before
  // removing; on removal those references become clearly-marked "missing"
  // placeholders in the block editor rather than silently breaking.
  const handleRemove = (exercise: Exercise): void => {
    const referencing = blocksReferencing(exercise.id, blocks);
    const warning =
      referencing.length === 0
        ? `Remove "${exercise.name}"? This cannot be undone.`
        : `"${exercise.name}" is used by ${referencing.length} block(s): ` +
          `${referencing.map((b) => b.name).join(", ")}. ` +
          "Those blocks will show a missing-exercise placeholder. Remove anyway?";
    if (window.confirm(warning)) {
      removeDeviceExercise(exercise.id);
    }
  };

  return (
    <section className="exercise-catalog">
      <header className="exercise-catalog__head">
        <h1>Exercises</h1>
        <a className="button" href={formatRoute({ kind: "exercise-detail", id: NEW_EXERCISE_ID })}>
          Add new
        </a>
      </header>

      <div className="exercise-catalog__controls">
        <input
          type="search"
          placeholder="Search name, tag, or text…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search exercises"
        />
        <select
          value={tag ?? ""}
          onChange={(e) => setTag(e.target.value === "" ? null : e.target.value)}
          aria-label="Filter by tag"
        >
          <option value="">All tags</option>
          {tags.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          loaded={seedLoaded}
          hasAny={exercises.length > 0}
          loadingLabel="Loading exercises…"
          noMatchLabel="No exercises match your search."
          emptyLabel="No exercises yet."
          createHref={formatRoute({ kind: "exercise-detail", id: NEW_EXERCISE_ID })}
          createLabel="Create your first exercise"
        />
      ) : (
        <ul className="exercise-catalog__list">
          {visible.map((exercise) => (
            <ExerciseRow key={exercise.id} exercise={exercise} onRemove={handleRemove} />
          ))}
        </ul>
      )}
    </section>
  );
}
