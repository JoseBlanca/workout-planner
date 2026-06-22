// Block catalog view (spec §7.1): a searchable list merging seed + device blocks,
// with seed/device badges, an item count, Add-new, Open, Duplicate (seed AND
// device → a device copy to edit), and Remove (device only, with confirmation).
// Filtering lives in the pure `block-filter` helper; this component is thin. Side
// effects (id generation, store writes, navigation) live at the edge here.

import { type ReactNode, useState } from "react";
import { blockHash } from "../domain/content-hash.ts";
import type { Block, ContentHash, Exercise } from "../domain/types.ts";
import { formatRoute } from "../lib/router.ts";
import { storeApi } from "../lib/use-store.ts";
import { filterBlocks } from "./block-filter.ts";
import { workoutsReferencing } from "./block-references.ts";
import { uniqueCopyName } from "./duplicate-name.ts";
import { EmptyState } from "./EmptyState.tsx";
import { useBlocks } from "./use-blocks.ts";

/** The reserved block id that opens the editor in create mode. */
export const NEW_BLOCK_ID = "new";

/** Build an id → content-hash lookup for the merged exercises (for block hashing). */
function exerciseHashLookup(exercises: readonly Exercise[]): Map<string, ContentHash> {
  return new Map(exercises.map((e) => [e.id, e.contentHash]));
}

function removeDeviceBlock(id: string): void {
  const current = storeApi.getSnapshot();
  storeApi.setStore({
    ...current,
    blocks: current.blocks.filter((b) => b.id !== id),
  });
}

/**
 * Persist a device copy of `source` under a fresh id; returns the new id (or null).
 * The copy gets a uniquified "(copy …)" name so duplicating twice never produces a
 * content-identical block that the merge dedups onto the prior copy → dead page.
 */
function duplicateBlock(
  source: Block,
  exercises: readonly Exercise[],
  existingNames: readonly string[],
): string | null {
  const newId = crypto.randomUUID();
  const copy: Block = {
    ...source,
    id: newId,
    name: uniqueCopyName(source.name, existingNames),
    source: "device",
    items: source.items.map((item) => ({ ...item })),
    contentHash: "" as ContentHash,
  };
  const withHash: Block = { ...copy, contentHash: blockHash(copy, exerciseHashLookup(exercises)) };
  const current = storeApi.getSnapshot();
  const result = storeApi.setStore({ ...current, blocks: [...current.blocks, withHash] });
  return result.ok ? newId : null;
}

interface RowProps {
  readonly block: Block;
  readonly onRemove: (block: Block) => void;
  readonly onDuplicate: (block: Block) => void;
}

function BlockRow({ block, onRemove, onDuplicate }: RowProps): ReactNode {
  const count = block.items.length;
  return (
    <li className="exercise-row">
      <a className="exercise-row__open" href={formatRoute({ kind: "block-detail", id: block.id })}>
        <span className="exercise-row__name">{block.name}</span>
        <span className="app-shell__note">
          {count} {count === 1 ? "exercise" : "exercises"}
        </span>
      </a>
      <span className={`badge badge--${block.source}`}>{block.source}</span>
      <button type="button" onClick={() => onDuplicate(block)}>
        Duplicate
      </button>
      {block.source === "device" ? (
        <button type="button" onClick={() => onRemove(block)}>
          Remove
        </button>
      ) : null}
    </li>
  );
}

export function BlockCatalog(): ReactNode {
  const { blocks, exercises, workouts, seedLoaded } = useBlocks();
  const [query, setQuery] = useState("");

  const nameOf = (id: string): string | undefined => exercises.find((e) => e.id === id)?.name;
  const visible = filterBlocks(blocks, query, nameOf);

  const handleRemove = (block: Block): void => {
    // Removal safety (spec §7.1): warn and list any workouts (seed or device) that
    // reference this block. A removed block becomes a clearly-marked missing-ref
    // placeholder in those workouts' editors rather than silently breaking the run.
    const affected = workoutsReferencing(block.id, workouts);
    const prefix =
      affected.length === 0
        ? ""
        : `This block is used by ${affected.length} workout${affected.length === 1 ? "" : "s"}: ${affected
            .map((w) => w.name)
            .join(", ")}. They will show a missing block.\n\n`;
    const ok = window.confirm(`${prefix}Remove "${block.name}"? This cannot be undone.`);
    if (ok) {
      removeDeviceBlock(block.id);
    }
  };

  const handleDuplicate = (block: Block): void => {
    const newId = duplicateBlock(
      block,
      exercises,
      blocks.map((b) => b.name),
    );
    if (newId !== null) {
      window.location.hash = formatRoute({ kind: "block-detail", id: newId });
    }
  };

  return (
    <section className="exercise-catalog">
      <header className="exercise-catalog__head">
        <h1>Blocks</h1>
        <a className="button" href={formatRoute({ kind: "block-detail", id: NEW_BLOCK_ID })}>
          Add new
        </a>
      </header>

      <div className="exercise-catalog__controls">
        <input
          type="search"
          placeholder="Search blocks by name or exercise…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search blocks"
        />
      </div>

      {visible.length === 0 ? (
        <EmptyState
          loaded={seedLoaded}
          hasAny={blocks.length > 0}
          loadingLabel="Loading blocks…"
          noMatchLabel="No blocks match your search."
          emptyLabel="No blocks yet. Group exercises into a reusable block to get started."
          createHref={formatRoute({ kind: "block-detail", id: NEW_BLOCK_ID })}
          createLabel="Create your first block"
        />
      ) : (
        <ul className="exercise-catalog__list">
          {visible.map((block) => (
            <BlockRow
              key={block.id}
              block={block}
              onRemove={handleRemove}
              onDuplicate={handleDuplicate}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
