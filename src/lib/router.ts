// Hash router (spec §3, §7). No dependency: works on GitHub Pages with no server
// config. The PURE parsing/formatting lives in `parseRoute` / `formatRoute`; the
// `useRoute` hook is a thin `useSyncExternalStore` subscription over `hashchange`.

import { useSyncExternalStore } from "react";
import { assertNever } from "../domain/types.ts";

/** A parsed application route: a discriminated union on `kind`. */
export type Route =
  | { readonly kind: "exercises" }
  | { readonly kind: "exercise-detail"; readonly id: string }
  | { readonly kind: "blocks" }
  | { readonly kind: "block-detail"; readonly id: string }
  | { readonly kind: "workouts" }
  | { readonly kind: "workout-detail"; readonly id: string }
  | { readonly kind: "run"; readonly workoutId: string }
  | { readonly kind: "settings" };

/** The route shown for `#/`, an empty hash, or anything unrecognised. */
export const DEFAULT_ROUTE: Route = { kind: "exercises" };

/** Percent-decode a single segment; a malformed escape yields `null` (not a throw). */
function decodeSegment(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null; // e.g. "50%" or a truncated "%E0%A4%A" -> URIError
  }
}

/**
 * Split a hash into path segments. Strips a leading `#` and `/`, drops a trailing
 * slash, and percent-decodes each segment. Empty input yields no segments. Returns
 * `null` if any segment is a malformed percent-escape (so the caller can fall back).
 */
function segmentsOf(hash: string): string[] | null {
  let path = hash;
  if (path.startsWith("#")) {
    path = path.slice(1);
  }
  if (path.startsWith("/")) {
    path = path.slice(1);
  }
  if (path.endsWith("/")) {
    path = path.slice(0, -1);
  }
  if (path === "") {
    return [];
  }
  const segments: string[] = [];
  for (const raw of path.split("/")) {
    const decoded = decodeSegment(raw);
    if (decoded === null) {
      return null;
    }
    segments.push(decoded);
  }
  return segments;
}

/** Parse a location hash into a `Route`. Never throws; unknown -> DEFAULT_ROUTE. */
export function parseRoute(hash: string): Route {
  const segments = segmentsOf(hash);
  if (segments === null) {
    return DEFAULT_ROUTE; // malformed percent-escape
  }
  const [head, param, extra] = segments;
  if (head === undefined) {
    return DEFAULT_ROUTE;
  }
  if (extra !== undefined) {
    return DEFAULT_ROUTE; // too many segments
  }

  switch (head) {
    case "exercises":
      return param === undefined ? { kind: "exercises" } : { kind: "exercise-detail", id: param };
    case "blocks":
      return param === undefined ? { kind: "blocks" } : { kind: "block-detail", id: param };
    case "workouts":
      return param === undefined ? { kind: "workouts" } : { kind: "workout-detail", id: param };
    case "run":
      return param === undefined ? DEFAULT_ROUTE : { kind: "run", workoutId: param };
    case "settings":
      return param === undefined ? { kind: "settings" } : DEFAULT_ROUTE;
    default:
      return DEFAULT_ROUTE;
  }
}

/** Format a `Route` back into a location hash. */
export function formatRoute(route: Route): string {
  switch (route.kind) {
    case "exercises":
      return "#/exercises";
    case "exercise-detail":
      return `#/exercises/${encodeURIComponent(route.id)}`;
    case "blocks":
      return "#/blocks";
    case "block-detail":
      return `#/blocks/${encodeURIComponent(route.id)}`;
    case "workouts":
      return "#/workouts";
    case "workout-detail":
      return `#/workouts/${encodeURIComponent(route.id)}`;
    case "run":
      return `#/run/${encodeURIComponent(route.workoutId)}`;
    case "settings":
      return "#/settings";
    default:
      return assertNever(route);
  }
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

function getSnapshot(): string {
  return window.location.hash;
}

/** Subscribe to the current route; re-renders on `hashchange`. */
export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, getSnapshot, () => "");
  return parseRoute(hash);
}
