// Pure helpers for the exercise editor (spec §7.2). The component holds string
// form state and side effects (id generation, FileReader, IndexedDB) at the edge;
// these functions are pure so the assembly + validation logic is unit-tested.

import { exerciseHash } from "../domain/content-hash.ts";
import type { Exercise, ExerciseImage, MetricKind, SetMetric } from "../domain/types.ts";

/**
 * The editor's form state: all scalar fields are strings (raw input values) so
 * the form stays a controlled, parse-on-build component. `metricKind` is "" when
 * unset. `image` is the already-resolved pasted image (the FileReader read
 * happens at the component edge), or `null`.
 */
export interface ExerciseFormValues {
  readonly name: string;
  readonly text: string;
  readonly metricKind: MetricKind | "";
  readonly metricValue: string;
  readonly defaultSets: string;
  readonly defaultRestSeconds: string;
  readonly tags: string;
  readonly image: ExerciseImage | null;
}

/** Parse a string to a finite number, or `undefined` if blank/invalid. */
function parseNumber(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return undefined;
  }
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : undefined;
}

/** Split a comma-separated tags string into a trimmed, non-empty list. */
function parseTags(raw: string): string[] {
  return raw
    .split(",")
    .map((tag) => tag.trim())
    .filter((tag) => tag !== "");
}

/** Build the default metric from the chosen kind + value, if both are usable. */
function buildMetric(kind: MetricKind | "", value: string): SetMetric | undefined {
  if (kind === "") {
    return undefined;
  }
  const n = parseNumber(value);
  if (n === undefined) {
    return undefined;
  }
  return kind === "reps" ? { kind: "reps", reps: n } : { kind: "time", seconds: n };
}

/**
 * Assemble a device Exercise from form values and an externally-supplied `id`.
 * PURE: the id is injected (never generated here) so identical content yields an
 * identical `contentHash` regardless of id — which is exactly what lets an
 * identical "Save as new" dedup against an existing exercise via the merge. Blank
 * optionals are dropped (respecting `exactOptionalPropertyTypes`).
 */
export function buildExercise(form: ExerciseFormValues, id: string): Exercise {
  const text = form.text.trim();
  const metricKind = form.metricKind === "" ? undefined : form.metricKind;
  const defaultMetric = buildMetric(form.metricKind, form.metricValue);
  const defaultSets = parseNumber(form.defaultSets);
  const defaultRestSeconds = parseNumber(form.defaultRestSeconds);
  const tags = parseTags(form.tags);

  const draft: Exercise = {
    id,
    name: form.name.trim(),
    source: "device",
    contentHash: "" as Exercise["contentHash"],
    ...(text !== "" ? { text } : {}),
    ...(form.image !== null ? { image: form.image } : {}),
    ...(metricKind !== undefined ? { metricKind } : {}),
    ...(defaultMetric !== undefined ? { defaultMetric } : {}),
    ...(defaultSets !== undefined ? { defaultSets } : {}),
    ...(defaultRestSeconds !== undefined ? { defaultRestSeconds } : {}),
    ...(tags.length > 0 ? { tags } : {}),
  };
  return { ...draft, contentHash: exerciseHash(draft) };
}

/** Prefill form values from an existing exercise (for view/edit/duplicate). */
export function formFromExercise(exercise: Exercise): ExerciseFormValues {
  const metric = exercise.defaultMetric;
  const metricValue =
    metric === undefined
      ? ""
      : metric.kind === "reps"
        ? String(metric.reps)
        : String(metric.seconds);
  return {
    name: exercise.name,
    text: exercise.text ?? "",
    metricKind: exercise.metricKind ?? "",
    metricValue,
    defaultSets: exercise.defaultSets === undefined ? "" : String(exercise.defaultSets),
    defaultRestSeconds:
      exercise.defaultRestSeconds === undefined ? "" : String(exercise.defaultRestSeconds),
    tags: (exercise.tags ?? []).join(", "),
    image: exercise.image ?? null,
  };
}

/** A blank form (create mode). */
export const EMPTY_FORM: ExerciseFormValues = {
  name: "",
  text: "",
  metricKind: "",
  metricValue: "",
  defaultSets: "",
  defaultRestSeconds: "",
  tags: "",
  image: null,
};

/** Where to navigate after a "Save as new", and whether a save is even needed. */
export interface SaveTarget {
  /** The id of the exercise that will be shown — the new one, or its dedup twin. */
  readonly targetId: string;
  /** False when an identical exercise already exists (skip persisting a duplicate). */
  readonly shouldPersist: boolean;
}

/**
 * Resolve the post-save navigation target. Exercises dedup by content hash, so a
 * freshly-built exercise that is byte-identical to one already in the merged
 * catalog (a seed twin, or one the user already saved) would be deduped away — its
 * minted id never appears in the catalog, leaving a dead "not found" page. So:
 * if a twin exists, navigate to the TWIN's id and skip persisting a redundant
 * device copy; otherwise persist and navigate to the new id.
 */
export function resolveSaveTarget(merged: readonly Exercise[], built: Exercise): SaveTarget {
  const twin = merged.find((exercise) => exercise.contentHash === built.contentHash);
  return twin === undefined
    ? { targetId: built.id, shouldPersist: true }
    : { targetId: twin.id, shouldPersist: false };
}

/**
 * Pick the first `image/*` item from a clipboard DataTransferItemList, or `null`
 * if there is none (e.g. plain text was pasted). PURE: reading the blob to a
 * dataUrl is an async side effect done by the caller (FileReader at the edge).
 */
export function pickImageItem(
  items: DataTransferItemList | null | undefined,
): DataTransferItem | null {
  if (!items) {
    return null;
  }
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item?.type.startsWith("image/")) {
      return item;
    }
  }
  return null;
}
