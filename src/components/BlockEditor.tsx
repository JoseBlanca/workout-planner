// Block detail + create/edit editor (spec §4 defaults/overrides, §5, §7.3).
//
// - Create mode (reserved id "new"): a blank editable form → "Create block".
// - Device block: editable IN PLACE (same id, recomputed hash) → "Save changes".
// - Seed block: a read-only view with "Duplicate to edit" (builds a NEW device
//   copy and navigates to it).
//
// Adding an exercise prefills the item from the exercise's defaults (overridable).
// Items can be reordered (up/down), removed, and edited (sets / metric kind+value /
// rest). At least one item is required. A block item whose exerciseId is no longer
// in the merged catalog renders as a clearly-marked "missing exercise" placeholder
// (no crash) and can still be edited/removed.
//
// Pure assembly/validation/item-ops live in `block-editor-helpers`. Side effects —
// id generation (`crypto.randomUUID`), store writes, navigation — happen here.

import { type ReactNode, useMemo, useState } from "react";
import type { Block, BlockItem, ContentHash, Exercise, MetricKind } from "../domain/types.ts";
import { formatRoute } from "../lib/router.ts";
import { storeApi } from "../lib/use-store.ts";
import { NEW_BLOCK_ID } from "./BlockCatalog.tsx";
import {
  addItem,
  type BlockFormValues,
  buildBlock,
  defaultItemFor,
  EMPTY_BLOCK_FORM,
  formFromBlock,
  removeItem,
  reorderItem,
  resolveBlockSaveTarget,
  validateBlock,
} from "./block-editor-helpers.ts";
import { uniqueCopyName } from "./duplicate-name.ts";
import { useBlocks } from "./use-blocks.ts";

function navigateTo(id: string): void {
  window.location.hash = formatRoute({ kind: "block-detail", id });
}

function exerciseHashLookup(exercises: readonly Exercise[]): Map<string, ContentHash> {
  return new Map(exercises.map((e) => [e.id, e.contentHash]));
}

interface EditorProps {
  /** The block id from the route, or the reserved create-mode id. */
  readonly id: string;
}

export function BlockEditor({ id }: EditorProps): ReactNode {
  const { blocks, exercises, seedLoaded } = useBlocks();
  const isCreate = id === NEW_BLOCK_ID;
  const source = isCreate ? undefined : blocks.find((b) => b.id === id);

  if (source !== undefined && source.source === "seed") {
    return <SeedBlockView block={source} blocks={blocks} exercises={exercises} />;
  }

  const initial = source === undefined ? EMPTY_BLOCK_FORM : formFromBlock(source);
  const heading = isCreate ? "New block" : (source?.name ?? "Block");

  return (
    <EditorForm
      key={source?.id ?? "new"}
      initial={initial}
      editingId={source?.id ?? null}
      missing={!isCreate && source === undefined && seedLoaded}
      heading={heading}
      blocks={blocks}
      exercises={exercises}
    />
  );
}

// --- Seed block: read-only view + Duplicate to edit ------------------------------

interface SeedViewProps {
  readonly block: Block;
  /** The merged block catalog, so the copy name is uniquified against all blocks. */
  readonly blocks: readonly Block[];
  readonly exercises: readonly Exercise[];
}

function SeedBlockView({ block, blocks, exercises }: SeedViewProps): ReactNode {
  const handleDuplicate = (): void => {
    // A pristine duplicate would be byte-identical to the seed (same content hash)
    // and so dedup away on the next merge, leaving the minted id on a dead page. A
    // uniquified "(copy …)" name makes the copy genuinely new — and distinct from any
    // prior copy — so it is editable and persistable (mirrors BlockCatalog's Duplicate).
    const newId = crypto.randomUUID();
    const form = formFromBlock(block);
    const built = buildBlock(
      {
        ...form,
        name: uniqueCopyName(
          form.name,
          blocks.map((b) => b.name),
        ),
      },
      newId,
      exerciseHashLookup(exercises),
    );
    const current = storeApi.getSnapshot();
    const result = storeApi.setStore({ ...current, blocks: [...current.blocks, built] });
    if (result.ok) {
      navigateTo(newId);
    }
  };

  return (
    <section className="exercise-editor">
      <header className="exercise-editor__head">
        <h1>{block.name}</h1>
        <a href={formatRoute({ kind: "blocks" })}>Back to catalog</a>
      </header>
      <p className="app-shell__note">
        This is a read-only seed template. Duplicate it to edit your own copy.
      </p>
      <ul className="block-editor__items">
        {block.items.map((item, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: read-only positional list; exerciseId can repeat, index disambiguates.
          <li key={`${item.exerciseId}-${index}`} className="block-editor__item">
            <span className="exercise-row__name">{nameFor(item.exerciseId, exercises)}</span>
            <span className="app-shell__note">{describeItem(item)}</span>
          </li>
        ))}
      </ul>
      <button type="button" onClick={handleDuplicate}>
        Duplicate to edit
      </button>
    </section>
  );
}

function nameFor(exerciseId: string, exercises: readonly Exercise[]): string {
  return exercises.find((e) => e.id === exerciseId)?.name ?? "(missing exercise)";
}

function describeItem(item: BlockItem): string {
  const metric =
    item.metric.kind === "reps" ? `${item.metric.reps} reps` : `${item.metric.seconds}s`;
  return `${item.sets} × ${metric}, rest ${item.restSecondsBetweenSets}s`;
}

// --- Editable form (create / device-in-place) ------------------------------------

interface FormProps {
  readonly initial: BlockFormValues;
  /** The id of the block being edited in place, or null in create mode. */
  readonly editingId: string | null;
  readonly missing: boolean;
  readonly heading: string;
  readonly blocks: readonly Block[];
  readonly exercises: readonly Exercise[];
}

function EditorForm({
  initial,
  editingId,
  missing,
  heading,
  blocks,
  exercises,
}: FormProps): ReactNode {
  const [name, setName] = useState(initial.name);
  const [items, setItems] = useState<readonly BlockItem[]>(initial.items);
  const [error, setError] = useState<string | null>(null);
  const [pickerId, setPickerId] = useState("");

  const hashLookup = useMemo(() => exerciseHashLookup(exercises), [exercises]);

  const updateItem = (index: number, next: BlockItem): void => {
    setItems((prev) => prev.map((item, i) => (i === index ? next : item)));
  };

  const handleAdd = (): void => {
    const exercise = exercises.find((e) => e.id === pickerId);
    if (exercise === undefined) {
      return;
    }
    setItems((prev) => addItem(prev, defaultItemFor(exercise)));
    setPickerId("");
  };

  const handleSave = (): void => {
    const form: BlockFormValues = { name, items };
    const validation = validateBlock(form);
    if (!validation.ok) {
      setError(validation.error);
      return;
    }
    const newId = editingId ?? crypto.randomUUID();
    const built = buildBlock(form, newId, hashLookup);
    const target = resolveBlockSaveTarget(blocks, built, editingId);

    if (!target.shouldPersist) {
      navigateTo(target.targetId);
      return;
    }

    const current = storeApi.getSnapshot();
    // In-place edit replaces the existing device block by id; create appends.
    const nextBlocks =
      editingId !== null && current.blocks.some((b) => b.id === editingId)
        ? current.blocks.map((b) => (b.id === editingId ? built : b))
        : [...current.blocks, built];
    const result = storeApi.setStore({ ...current, blocks: nextBlocks });
    if (!result.ok) {
      setError(`Could not save: ${result.error}`);
      return;
    }
    navigateTo(target.targetId);
  };

  const saveLabel = editingId === null ? "Create block" : "Save changes";

  return (
    <section className="exercise-editor">
      <header className="exercise-editor__head">
        <h1>{heading}</h1>
        <a href={formatRoute({ kind: "blocks" })}>Back to catalog</a>
      </header>

      {missing ? (
        <p className="app-shell__note">
          This block could not be found. You can create a new one below.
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
            Add exercise
            <select value={pickerId} onChange={(e) => setPickerId(e.target.value)}>
              <option value="">— choose an exercise —</option>
              {exercises.map((exercise) => (
                <option key={exercise.id} value={exercise.id}>
                  {exercise.name}
                </option>
              ))}
            </select>
          </label>
          <button type="button" onClick={handleAdd} disabled={pickerId === ""}>
            Add
          </button>
        </div>

        {items.length === 0 ? (
          <p className="app-shell__note">Add at least one exercise to this block.</p>
        ) : (
          <ul className="block-editor__items">
            {items.map((item, index) => (
              <ItemRow
                // biome-ignore lint/suspicious/noArrayIndexKey: items are positional and reorderable; index is the stable identity here.
                key={index}
                item={item}
                exercise={exercises.find((e) => e.id === item.exerciseId)}
                index={index}
                count={items.length}
                onChange={(next) => updateItem(index, next)}
                onRemove={() => setItems((prev) => removeItem(prev, index))}
                onMoveUp={() => setItems((prev) => reorderItem(prev, index, index - 1))}
                onMoveDown={() => setItems((prev) => reorderItem(prev, index, index + 1))}
              />
            ))}
          </ul>
        )}

        {error !== null ? <p className="exercise-editor__error">{error}</p> : null}

        <button type="submit">{saveLabel}</button>
      </form>
    </section>
  );
}

// --- One editable block item -----------------------------------------------------

interface ItemRowProps {
  readonly item: BlockItem;
  /** The resolved exercise, or undefined when the reference is missing. */
  readonly exercise: Exercise | undefined;
  readonly index: number;
  readonly count: number;
  readonly onChange: (next: BlockItem) => void;
  readonly onRemove: () => void;
  readonly onMoveUp: () => void;
  readonly onMoveDown: () => void;
}

function ItemRow({
  item,
  exercise,
  index,
  count,
  onChange,
  onRemove,
  onMoveUp,
  onMoveDown,
}: ItemRowProps): ReactNode {
  const setSets = (raw: string): void => {
    onChange({ ...item, sets: toInt(raw, item.sets) });
  };
  const setRest = (raw: string): void => {
    onChange({ ...item, restSecondsBetweenSets: toInt(raw, item.restSecondsBetweenSets) });
  };
  const setMetricKind = (kind: MetricKind): void => {
    onChange({
      ...item,
      metric: kind === "reps" ? { kind: "reps", reps: 10 } : { kind: "time", seconds: 30 },
    });
  };
  const setMetricValue = (raw: string): void => {
    const value = toInt(raw, metricValue(item));
    onChange({
      ...item,
      metric:
        item.metric.kind === "reps"
          ? { kind: "reps", reps: value }
          : { kind: "time", seconds: value },
    });
  };

  return (
    <li
      className={`block-editor__item${exercise === undefined ? " block-editor__item--missing" : ""}`}
    >
      <div className="block-editor__item-head">
        <span className="exercise-row__name">{exercise?.name ?? "Missing exercise"}</span>
        {exercise === undefined ? <span className="badge badge--missing">missing</span> : null}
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
          <button type="button" onClick={onRemove} aria-label="Remove item">
            Remove
          </button>
        </div>
      </div>
      <div className="block-editor__item-fields">
        <label>
          Sets
          <input
            type="number"
            min="1"
            value={String(item.sets)}
            onChange={(e) => setSets(e.target.value)}
          />
        </label>
        <label>
          Metric
          <select
            value={item.metric.kind}
            onChange={(e) => setMetricKind(e.target.value as MetricKind)}
          >
            <option value="reps">reps</option>
            <option value="time">time (seconds)</option>
          </select>
        </label>
        <label>
          {item.metric.kind === "reps" ? "Reps" : "Seconds"}
          <input
            type="number"
            min="1"
            value={String(metricValue(item))}
            onChange={(e) => setMetricValue(e.target.value)}
          />
        </label>
        <label>
          Rest (seconds)
          <input
            type="number"
            min="0"
            value={String(item.restSecondsBetweenSets)}
            onChange={(e) => setRest(e.target.value)}
          />
        </label>
      </div>
    </li>
  );
}

function metricValue(item: BlockItem): number {
  return item.metric.kind === "reps" ? item.metric.reps : item.metric.seconds;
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
