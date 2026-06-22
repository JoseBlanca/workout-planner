// Workout detail + create/edit editor (spec §5, §6.1, §7.4, §10[Q4]).
//
// - Create mode (reserved id "new"): a blank editable form → "Create workout".
// - Device workout: editable IN PLACE (same id, recomputed hash) → "Save changes".
// - Seed workout: a read-only view with "Duplicate to edit" (builds a NEW device
//   copy and navigates to it).
//
// Reference semantics (§10[Q4], RESOLVED: reference by id): a workout references its
// blocks BY ID. When displaying, each blockRef is resolved against the CURRENT merged
// block catalog, so a block edit shows through immediately. The workout's content
// hash (computed in `buildWorkout`) is recursive through the referenced blocks'
// content hashes, so editing a block changes every workout that uses it.
//
// Blocks can be added from the merged block catalog (picker by name), reordered
// (up/down), and removed. Two rest inputs (between exercises, between blocks). At
// least one block is required. The view expands each referenced block to its
// exercises (§7.4). A blockRef whose block is no longer in the merged catalog (e.g.
// the block was removed) renders as a clearly-marked "missing block" placeholder
// (no crash) and stays removable. A Start run button navigates to #/run/:id.
//
// Pure assembly/validation/blockRef-ops live in `workout-editor-helpers`. Side
// effects — id generation (`crypto.randomUUID`), the createdAt timestamp
// (`new Date().toISOString()`), store writes, navigation — happen here.

import { type ReactNode, useMemo, useState } from "react";
import type { Block, ContentHash, Exercise, Workout } from "../domain/types.ts";
import { formatRoute } from "../lib/router.ts";
import { storeApi } from "../lib/use-store.ts";
import { uniqueCopyName } from "./duplicate-name.ts";
import { useWorkouts } from "./use-workouts.ts";
import { NEW_WORKOUT_ID } from "./WorkoutCatalog.tsx";
import {
  addBlockRef,
  buildWorkout,
  EMPTY_WORKOUT_FORM,
  formFromWorkout,
  removeBlockRef,
  reorderBlockRef,
  resolveWorkoutSaveTarget,
  validateWorkout,
  type WorkoutFormValues,
} from "./workout-editor-helpers.ts";

function navigateTo(id: string): void {
  window.location.hash = formatRoute({ kind: "workout-detail", id });
}

function blockHashLookup(blocks: readonly Block[]): Map<string, ContentHash> {
  return new Map(blocks.map((b) => [b.id, b.contentHash]));
}

interface EditorProps {
  /** The workout id from the route, or the reserved create-mode id. */
  readonly id: string;
}

export function WorkoutEditor({ id }: EditorProps): ReactNode {
  const { workouts, blocks, exercises, seedLoaded } = useWorkouts();
  const isCreate = id === NEW_WORKOUT_ID;
  const source = isCreate ? undefined : workouts.find((w) => w.id === id);

  if (source !== undefined && source.source === "seed") {
    return (
      <SeedWorkoutView workout={source} workouts={workouts} blocks={blocks} exercises={exercises} />
    );
  }

  const initial = source === undefined ? EMPTY_WORKOUT_FORM : formFromWorkout(source);
  const heading = isCreate ? "New workout" : (source?.name ?? "Workout");

  return (
    <EditorForm
      key={source?.id ?? "new"}
      initial={initial}
      editingId={source?.id ?? null}
      missing={!isCreate && source === undefined && seedLoaded}
      heading={heading}
      workouts={workouts}
      blocks={blocks}
      exercises={exercises}
    />
  );
}

// --- Block → exercises expansion (shared by seed view + editor rows) -------------

/** The exercise names of a block, in order; missing exercise refs are labeled. */
function blockExerciseNames(block: Block, exercises: readonly Exercise[]): string[] {
  return block.items.map(
    (item) => exercises.find((e) => e.id === item.exerciseId)?.name ?? "(missing exercise)",
  );
}

interface BlockSummaryProps {
  readonly blockId: string;
  readonly blocks: readonly Block[];
  readonly exercises: readonly Exercise[];
}

/** A referenced block expanded to its exercises, or a missing-block placeholder. */
function BlockSummary({ blockId, blocks, exercises }: BlockSummaryProps): ReactNode {
  const block = blocks.find((b) => b.id === blockId);
  if (block === undefined) {
    return (
      <div className="block-editor__item-head">
        <span className="exercise-row__name">Missing block</span>
        <span className="badge badge--missing">missing</span>
      </div>
    );
  }
  const names = blockExerciseNames(block, exercises);
  return (
    <>
      <div className="block-editor__item-head">
        <span className="exercise-row__name">{block.name}</span>
        <span className={`badge badge--${block.source}`}>{block.source}</span>
      </div>
      <span className="app-shell__note">
        {names.length > 0 ? names.join(", ") : "no exercises"}
      </span>
    </>
  );
}

// --- Seed workout: read-only view + Duplicate to edit ----------------------------

interface SeedViewProps {
  readonly workout: Workout;
  /** The merged workout catalog, so the copy name is uniquified against all workouts. */
  readonly workouts: readonly Workout[];
  readonly blocks: readonly Block[];
  readonly exercises: readonly Exercise[];
}

function SeedWorkoutView({ workout, workouts, blocks, exercises }: SeedViewProps): ReactNode {
  const handleDuplicate = (): void => {
    // A pristine duplicate would be content-identical to the seed (same content
    // hash) and so dedup away on the next merge, leaving the minted id on a dead
    // page. A uniquified "(copy …)" name makes the copy genuinely new — and distinct
    // from any prior copy — so it is editable and persistable (mirrors WorkoutCatalog).
    const newId = crypto.randomUUID();
    const form = formFromWorkout(workout);
    const built = buildWorkout(
      {
        ...form,
        name: uniqueCopyName(
          form.name,
          workouts.map((w) => w.name),
        ),
      },
      newId,
      blockHashLookup(blocks),
      new Date().toISOString(),
    );
    const current = storeApi.getSnapshot();
    const result = storeApi.setStore({ ...current, workouts: [...current.workouts, built] });
    if (result.ok) {
      navigateTo(newId);
    }
  };

  return (
    <section className="exercise-editor">
      <header className="exercise-editor__head">
        <h1>{workout.name}</h1>
        <a href={formatRoute({ kind: "workouts" })}>Back to catalog</a>
      </header>
      <p className="app-shell__note">
        This is a read-only seed template. Duplicate it to edit your own copy.
      </p>
      <p className="app-shell__note">
        Rest between exercises: {workout.restSecondsBetweenExercises}s · between blocks:{" "}
        {workout.restSecondsBetweenBlocks}s
      </p>
      <ul className="block-editor__items">
        {workout.blockRefs.map((blockId, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: read-only positional list; a block id can repeat, index disambiguates.
          <li key={`${blockId}-${index}`} className="block-editor__item">
            <BlockSummary blockId={blockId} blocks={blocks} exercises={exercises} />
          </li>
        ))}
      </ul>
      <div className="exercise-editor__actions">
        <a className="button" href={formatRoute({ kind: "run", workoutId: workout.id })}>
          Start run
        </a>
        <button type="button" onClick={handleDuplicate}>
          Duplicate to edit
        </button>
      </div>
    </section>
  );
}

// --- Editable form (create / device-in-place) ------------------------------------

interface FormProps {
  readonly initial: WorkoutFormValues;
  /** The id of the workout being edited in place, or null in create mode. */
  readonly editingId: string | null;
  readonly missing: boolean;
  readonly heading: string;
  readonly workouts: readonly Workout[];
  readonly blocks: readonly Block[];
  readonly exercises: readonly Exercise[];
}

function EditorForm({
  initial,
  editingId,
  missing,
  heading,
  workouts,
  blocks,
  exercises,
}: FormProps): ReactNode {
  const [name, setName] = useState(initial.name);
  const [blockRefs, setBlockRefs] = useState<readonly string[]>(initial.blockRefs);
  const [restExercises, setRestExercises] = useState(initial.restSecondsBetweenExercises);
  const [restBlocks, setRestBlocks] = useState(initial.restSecondsBetweenBlocks);
  const [error, setError] = useState<string | null>(null);
  const [pickerId, setPickerId] = useState("");

  const hashLookup = useMemo(() => blockHashLookup(blocks), [blocks]);

  const handleAdd = (): void => {
    if (pickerId === "" || blocks.find((b) => b.id === pickerId) === undefined) {
      return;
    }
    setBlockRefs((prev) => addBlockRef(prev, pickerId));
    setPickerId("");
  };

  const handleSave = (): void => {
    const form: WorkoutFormValues = {
      name,
      blockRefs,
      restSecondsBetweenExercises: restExercises,
      restSecondsBetweenBlocks: restBlocks,
    };
    const validation = validateWorkout(form);
    if (!validation.ok) {
      setError(validation.error);
      return;
    }
    const newId = editingId ?? crypto.randomUUID();
    // createdAt: preserve the original when editing in place; mint a fresh one for
    // create/duplicate. It is metadata (excluded from the hash), generated at the edge.
    const createdAt =
      (editingId !== null ? workouts.find((w) => w.id === editingId)?.createdAt : undefined) ??
      new Date().toISOString();
    const built = buildWorkout(form, newId, hashLookup, createdAt);
    const target = resolveWorkoutSaveTarget(workouts, built, editingId);

    if (!target.shouldPersist) {
      navigateTo(target.targetId);
      return;
    }

    const current = storeApi.getSnapshot();
    // In-place edit replaces the existing device workout by id; create appends.
    const nextWorkouts =
      editingId !== null && current.workouts.some((w) => w.id === editingId)
        ? current.workouts.map((w) => (w.id === editingId ? built : w))
        : [...current.workouts, built];
    const result = storeApi.setStore({ ...current, workouts: nextWorkouts });
    if (!result.ok) {
      setError(`Could not save: ${result.error}`);
      return;
    }
    navigateTo(target.targetId);
  };

  const saveLabel = editingId === null ? "Create workout" : "Save changes";

  return (
    <section className="exercise-editor">
      <header className="exercise-editor__head">
        <h1>{heading}</h1>
        <a href={formatRoute({ kind: "workouts" })}>Back to catalog</a>
      </header>

      {missing ? (
        <p className="app-shell__note">
          This workout could not be found. You can create a new one below.
        </p>
      ) : null}

      <form
        className="exercise-editor__form"
        onSubmit={(e) => {
          e.preventDefault();
          handleSave();
        }}
      >
        <label>
          Name (required)
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} required />
        </label>

        <div className="block-editor__add">
          <label>
            Add block
            <select value={pickerId} onChange={(e) => setPickerId(e.target.value)}>
              <option value="">— choose a block —</option>
              {blocks.map((block) => (
                <option key={block.id} value={block.id}>
                  {block.name}
                </option>
              ))}
            </select>
          </label>
          <button type="button" onClick={handleAdd} disabled={pickerId === ""}>
            Add
          </button>
        </div>

        {blockRefs.length === 0 ? (
          <p className="app-shell__note">Add at least one block to this workout.</p>
        ) : (
          <ul className="block-editor__items">
            {blockRefs.map((blockId, index) => (
              <BlockRefRow
                // biome-ignore lint/suspicious/noArrayIndexKey: blockRefs are positional and reorderable; index is the stable identity here.
                key={index}
                blockId={blockId}
                blocks={blocks}
                exercises={exercises}
                index={index}
                count={blockRefs.length}
                onRemove={() => setBlockRefs((prev) => removeBlockRef(prev, index))}
                onMoveUp={() => setBlockRefs((prev) => reorderBlockRef(prev, index, index - 1))}
                onMoveDown={() => setBlockRefs((prev) => reorderBlockRef(prev, index, index + 1))}
              />
            ))}
          </ul>
        )}

        <div className="block-editor__item-fields">
          <label>
            Rest between exercises (seconds)
            <input
              type="number"
              min="0"
              value={String(restExercises)}
              onChange={(e) => setRestExercises(toInt(e.target.value, restExercises))}
            />
          </label>
          <label>
            Rest between blocks (seconds)
            <input
              type="number"
              min="0"
              value={String(restBlocks)}
              onChange={(e) => setRestBlocks(toInt(e.target.value, restBlocks))}
            />
          </label>
        </div>

        {error !== null ? <p className="exercise-editor__error">{error}</p> : null}

        <div className="exercise-editor__actions">
          <button type="submit">{saveLabel}</button>
          {editingId !== null ? (
            <a className="button" href={formatRoute({ kind: "run", workoutId: editingId })}>
              Start run
            </a>
          ) : null}
        </div>
      </form>
    </section>
  );
}

// --- One editable blockRef -------------------------------------------------------

interface BlockRefRowProps {
  readonly blockId: string;
  readonly blocks: readonly Block[];
  readonly exercises: readonly Exercise[];
  readonly index: number;
  readonly count: number;
  readonly onRemove: () => void;
  readonly onMoveUp: () => void;
  readonly onMoveDown: () => void;
}

function BlockRefRow({
  blockId,
  blocks,
  exercises,
  index,
  count,
  onRemove,
  onMoveUp,
  onMoveDown,
}: BlockRefRowProps): ReactNode {
  const missing = blocks.find((b) => b.id === blockId) === undefined;
  return (
    <li className={`block-editor__item${missing ? " block-editor__item--missing" : ""}`}>
      <BlockSummary blockId={blockId} blocks={blocks} exercises={exercises} />
      <div className="block-editor__item-move">
        <button type="button" onClick={onMoveUp} disabled={index === 0} aria-label="Move up">
          ↑
        </button>
        <button
          type="button"
          onClick={onMoveDown}
          disabled={index === count - 1}
          aria-label="Move down"
        >
          ↓
        </button>
        <button type="button" onClick={onRemove} aria-label="Remove block">
          Remove
        </button>
      </div>
    </li>
  );
}

/** Parse an integer from an input value; falls back to `fallback` on blank/invalid. */
function toInt(raw: string, fallback: number): number {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return fallback;
  }
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : fallback;
}
