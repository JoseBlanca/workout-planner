// Exercise detail + create/edit editor (spec §7.2).
//
// Only `name` is required. Optional: markdown `text` with live preview, a
// clipboard-pasted image (clearable), metric kind + value, default sets, default
// rest, tags. Exercises are IMMUTABLE: Save always creates a NEW device exercise
// (an identical one dedups away via the merge), so the button reads "Save as new
// exercise". Opening any exercise (seed or device) prefills the form.
//
// Pure assembly/validation lives in `exercise-editor-helpers`. Side effects —
// id generation (`crypto.randomUUID`), FileReader (blob -> dataUrl), IndexedDB
// writes, navigation — happen here at the edge.

import { type ClipboardEvent, type ReactNode, useMemo, useState } from "react";
import type { Exercise, MetricKind } from "../domain/types.ts";
import { createImageStore } from "../lib/image-store.ts";
import { renderMarkdown } from "../lib/markdown.ts";
import { formatRoute } from "../lib/router.ts";
import { storeApi } from "../lib/use-store.ts";
import { NEW_EXERCISE_ID } from "./ExerciseCatalog.tsx";
import {
  buildExercise,
  EMPTY_FORM,
  type ExerciseFormValues,
  formFromExercise,
  pickImageItem,
  resolveSaveTarget,
} from "./exercise-editor-helpers.ts";
import { useExercises } from "./use-exercises.ts";

const imageStore = createImageStore();

/** Read a clipboard image item to a data URL (async edge effect). */
function readImageItem(item: DataTransferItem): Promise<string | null> {
  const file = item.getAsFile();
  if (file === null) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (): void => {
      resolve(typeof reader.result === "string" ? reader.result : null);
    };
    reader.onerror = (): void => resolve(null);
    reader.readAsDataURL(file);
  });
}

/** Convert a data URL to a Blob for IndexedDB storage. */
async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const response = await fetch(dataUrl);
  return response.blob();
}

function navigateTo(id: string): void {
  window.location.hash = formatRoute({ kind: "exercise-detail", id });
}

interface EditorProps {
  /** The exercise id from the route, or the reserved create-mode id. */
  readonly id: string;
}

export function ExerciseEditor({ id }: EditorProps): ReactNode {
  const { exercises, seedLoaded } = useExercises();
  const isCreate = id === NEW_EXERCISE_ID;
  const source = isCreate ? undefined : exercises.find((e) => e.id === id);

  // Seed the form once we know the source. `useMemo` keyed on identity prefills
  // when an existing exercise resolves; create mode starts blank.
  const initial = useMemo<ExerciseFormValues>(
    () => (source === undefined ? EMPTY_FORM : formFromExercise(source)),
    [source],
  );

  return (
    <EditorForm
      key={source?.id ?? "new"}
      initial={initial}
      missing={!isCreate && source === undefined && seedLoaded}
      heading={isCreate ? "New exercise" : (source?.name ?? "Exercise")}
      catalog={exercises}
    />
  );
}

interface FormProps {
  readonly initial: ExerciseFormValues;
  readonly missing: boolean;
  readonly heading: string;
  /** The merged seed+device catalog, used to resolve the post-save target. */
  readonly catalog: readonly Exercise[];
}

function EditorForm({ initial, missing, heading, catalog }: FormProps): ReactNode {
  const [form, setForm] = useState<ExerciseFormValues>(initial);
  const [error, setError] = useState<string | null>(null);

  const previewHtml = useMemo(() => renderMarkdown(form.text), [form.text]);

  const update = <K extends keyof ExerciseFormValues>(
    key: K,
    value: ExerciseFormValues[K],
  ): void => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>): void => {
    const item = pickImageItem(event.clipboardData?.items);
    if (item === null) {
      return; // not an image: let normal text paste proceed
    }
    event.preventDefault();
    readImageItem(item).then((dataUrl) => {
      if (dataUrl !== null) {
        update("image", { kind: "pasted", dataUrl });
      }
    });
  };

  const handleSave = (): void => {
    if (form.name.trim() === "") {
      setError("Name is required.");
      return;
    }
    const newId = crypto.randomUUID();
    const exercise = buildExercise(form, newId);

    // Exercises dedup by content hash. If an identical one already exists (a seed
    // twin or one already saved), persisting would create a device duplicate that
    // the merge drops — and navigating to the minted id would land on a dead
    // "not found" page. So navigate to the surviving twin and skip the save.
    const target = resolveSaveTarget(catalog, exercise);
    if (!target.shouldPersist) {
      navigateTo(target.targetId);
      return;
    }

    // Persist a pasted image blob to IndexedDB keyed by the new id (best-effort;
    // the in-memory store already carries the dataUrl for immediate display).
    if (exercise.image?.kind === "pasted") {
      void dataUrlToBlob(exercise.image.dataUrl)
        .then((blob) => imageStore.put(newId, blob))
        .catch(() => undefined);
    }

    const current = storeApi.getSnapshot();
    const result = storeApi.setStore({
      ...current,
      exercises: [...current.exercises, exercise],
    });
    if (!result.ok) {
      setError(`Could not save: ${result.error}`);
      return;
    }
    navigateTo(target.targetId);
  };

  const setMetricKind = (value: string): void => {
    update("metricKind", value === "" ? "" : (value as MetricKind));
  };

  return (
    <section className="exercise-editor">
      <header className="exercise-editor__head">
        <h1>{heading}</h1>
        <a href={formatRoute({ kind: "exercises" })}>Back to catalog</a>
      </header>

      {missing ? (
        <p className="app-shell__note">
          This exercise could not be found. You can create a new one below.
        </p>
      ) : null}

      <ImagePreview image={form.image} onClear={() => update("image", null)} />

      <form
        className="exercise-editor__form"
        onSubmit={(e) => {
          e.preventDefault();
          handleSave();
        }}
      >
        <label>
          Name (required)
          <input
            type="text"
            value={form.name}
            onChange={(e) => update("name", e.target.value)}
            required
          />
        </label>

        <label>
          Instructions (markdown — bold, italics, lists, links, inline code)
          <textarea
            value={form.text}
            onChange={(e) => update("text", e.target.value)}
            onPaste={handlePaste}
            rows={6}
            placeholder="Paste an image here, or write markdown instructions…"
          />
        </label>

        {form.text.trim() !== "" ? (
          <div className="exercise-editor__preview">
            <span className="app-shell__note">Preview</span>
            {/* SAFE: renderMarkdown escapes all input and sanitizes hrefs. */}
            {/* biome-ignore lint/security/noDangerouslySetInnerHtml: renderMarkdown guarantees escaped, sanitized HTML. */}
            <div dangerouslySetInnerHTML={{ __html: previewHtml }} />
          </div>
        ) : null}

        <div className="exercise-editor__metrics">
          <label>
            Metric kind
            <select value={form.metricKind} onChange={(e) => setMetricKind(e.target.value)}>
              <option value="">— none —</option>
              <option value="reps">reps</option>
              <option value="time">time (seconds)</option>
            </select>
          </label>
          <label>
            Default {form.metricKind === "time" ? "seconds" : "reps"}
            <input
              type="number"
              min="0"
              value={form.metricValue}
              onChange={(e) => update("metricValue", e.target.value)}
            />
          </label>
          <label>
            Default sets
            <input
              type="number"
              min="0"
              value={form.defaultSets}
              onChange={(e) => update("defaultSets", e.target.value)}
            />
          </label>
          <label>
            Default rest (seconds)
            <input
              type="number"
              min="0"
              value={form.defaultRestSeconds}
              onChange={(e) => update("defaultRestSeconds", e.target.value)}
            />
          </label>
        </div>

        <label>
          Tags (comma-separated)
          <input
            type="text"
            value={form.tags}
            onChange={(e) => update("tags", e.target.value)}
            placeholder="core, bodyweight"
          />
        </label>

        {error !== null ? <p className="exercise-editor__error">{error}</p> : null}

        <button type="submit">Save as new exercise</button>
      </form>
    </section>
  );
}

interface ImagePreviewProps {
  readonly image: Exercise["image"] | null;
  readonly onClear: () => void;
}

function ImagePreview({ image, onClear }: ImagePreviewProps): ReactNode {
  if (image === null || image === undefined) {
    return null;
  }
  const src = image.kind === "repo" ? `${import.meta.env.BASE_URL}${image.path}` : image.dataUrl;
  return (
    <div className="exercise-editor__image">
      <img src={src} alt="exercise" />
      {image.kind === "pasted" ? (
        <button type="button" onClick={onClear}>
          Clear image
        </button>
      ) : null}
    </div>
  );
}
