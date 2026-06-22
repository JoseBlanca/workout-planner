// Settings view (spec §7.6): export device data to a JSON file, import a file back
// (merge + dedup), clear device data, and show the app version / build info.
//
// The component is THIN: all serialize/parse/merge logic lives in
// `lib/export-import.ts` (pure, tested). Here we do only edge effects —
// `new Date()` for the export timestamp, Blob/object-URL download, FileReader
// upload, `window.confirm`, `storeApi.setStore`, and best-effort IndexedDB image
// writes/deletes. The store holds DEVICE entities only, so export/import/clear all
// operate on the device catalog; seed templates are never touched.

import { type ReactNode, useState } from "react";
import type { Catalog } from "../domain/merge.ts";
import { assertNever } from "../domain/types.ts";
import { applyImport, buildExport, parseImport, serializeExport } from "../lib/export-import.ts";
import { createImageStore } from "../lib/image-store.ts";
import { DEFAULT_STORE, type PersistedStore } from "../lib/store.ts";
import { storeApi, useStore } from "../lib/use-store.ts";

const imageStore = createImageStore();

/** The device catalog held in the store (device entities only). */
function deviceCatalogOf(store: PersistedStore): Catalog {
  return { exercises: store.exercises, blocks: store.blocks, workouts: store.workouts };
}

/** Trigger a browser download of `text` as a file named `filename`. Edge effect. */
function downloadJson(text: string, filename: string): void {
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

/** Convert a base64 data URL to a Blob for IndexedDB storage (edge effect). */
async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const response = await fetch(dataUrl);
  return response.blob();
}

/** A human summary of what an import did. */
interface ImportSummary {
  readonly added: number;
  readonly deduped: number;
  readonly unresolved: number;
}

type Feedback =
  | { readonly kind: "none" }
  | { readonly kind: "error"; readonly message: string }
  | { readonly kind: "imported"; readonly summary: ImportSummary }
  | { readonly kind: "cleared" };

export function Settings(): ReactNode {
  const store = useStore();
  const [feedback, setFeedback] = useState<Feedback>({ kind: "none" });

  const handleExport = (): void => {
    const file = buildExport(deviceCatalogOf(store), new Date().toISOString());
    const date = file.exportedAt.slice(0, 10); // YYYY-MM-DD
    downloadJson(serializeExport(file), `workout-planner-export-${date}.json`);
  };

  const handleImportFile = (file: File): void => {
    void file
      .text()
      .then((text) => {
        const parsed = parseImport(text);
        if (!parsed.ok) {
          setFeedback({ kind: "error", message: parsed.error });
          return;
        }
        const existing = deviceCatalogOf(storeApi.getSnapshot());
        const result = applyImport(existing, parsed.catalog);
        const current = storeApi.getSnapshot();
        const saved = storeApi.setStore({
          ...current,
          exercises: result.catalog.exercises,
          blocks: result.catalog.blocks,
          workouts: result.catalog.workouts,
        });
        if (!saved.ok) {
          setFeedback({ kind: "error", message: `Could not save imported data: ${saved.error}` });
          return;
        }
        // Best-effort: re-write pasted image bytes to IndexedDB so they rehydrate.
        for (const exercise of result.catalog.exercises) {
          if (exercise.image?.kind === "pasted") {
            const { dataUrl } = exercise.image;
            void dataUrlToBlob(dataUrl)
              .then((blob) => imageStore.put(exercise.id, blob))
              .catch(() => undefined);
          }
        }
        const added = result.exercises.added + result.blocks.added + result.workouts.added;
        const deduped = result.exercises.deduped + result.blocks.deduped + result.workouts.deduped;
        setFeedback({
          kind: "imported",
          summary: { added, deduped, unresolved: result.unresolved.length },
        });
      })
      .catch(() => {
        setFeedback({ kind: "error", message: "Could not read the selected file." });
      });
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0];
    if (file !== undefined) {
      handleImportFile(file);
    }
    // Reset so selecting the same file again re-fires the change event.
    event.target.value = "";
  };

  const handleClear = (): void => {
    const confirmed = window.confirm(
      "Clear all device data? This removes your exercises, blocks, workouts and any in-progress run. Seed templates are unaffected. This cannot be undone.",
    );
    if (!confirmed) {
      return;
    }
    // Best-effort: drop pasted image blobs for the cleared device exercises.
    for (const exercise of store.exercises) {
      if (exercise.image?.kind === "pasted") {
        void imageStore.delete(exercise.id).catch(() => undefined);
      }
    }
    const saved = storeApi.setStore(DEFAULT_STORE);
    setFeedback(
      saved.ok
        ? { kind: "cleared" }
        : { kind: "error", message: `Could not clear data: ${saved.error}` },
    );
  };

  const counts = {
    exercises: store.exercises.length,
    blocks: store.blocks.length,
    workouts: store.workouts.length,
  };

  return (
    <section className="settings">
      <h1>Settings</h1>

      <section className="settings__section">
        <h2>Export device data</h2>
        <p className="app-shell__note">
          Download your device exercises, blocks and workouts (with any pasted images) as a JSON
          file. Seed templates are not included.
        </p>
        <p className="app-shell__note">
          {counts.exercises} exercise(s), {counts.blocks} block(s), {counts.workouts} workout(s) on
          this device.
        </p>
        <button type="button" onClick={handleExport}>
          Export to JSON
        </button>
      </section>

      <section className="settings__section">
        <h2>Import data</h2>
        <p className="app-shell__note">
          Import a previously exported file. Entries already present are skipped (deduplicated).
        </p>
        <input type="file" accept="application/json" onChange={handleFileChange} />
      </section>

      <section className="settings__section">
        <h2>Clear device data</h2>
        <p className="app-shell__note">
          Remove all device exercises, blocks, workouts and any in-progress run. Seed templates are
          unaffected.
        </p>
        <button type="button" onClick={handleClear}>
          Clear device data
        </button>
      </section>

      <FeedbackBanner feedback={feedback} />

      <section className="settings__section settings__about">
        <h2>About</h2>
        <p className="app-shell__note">
          Workout Planner v{__APP_VERSION__} ({import.meta.env.MODE})
        </p>
      </section>
    </section>
  );
}

function FeedbackBanner({ feedback }: { readonly feedback: Feedback }): ReactNode {
  switch (feedback.kind) {
    case "none":
      return null;
    case "error":
      return <p className="settings__error">{feedback.message}</p>;
    case "cleared":
      return <p className="settings__result">Device data cleared.</p>;
    case "imported":
      return (
        <p className="settings__result">
          Imported: {feedback.summary.added} added, {feedback.summary.deduped} already present.
          {feedback.summary.unresolved > 0
            ? ` ${feedback.summary.unresolved} unresolved reference(s).`
            : ""}
        </p>
      );
    default:
      return assertNever(feedback);
  }
}
