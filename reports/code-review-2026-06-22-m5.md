# Code Review Report — 2026-06-22 (M5 — Workouts)

## Summary

Reviewed milestone M5 (workout catalog + editor + block-removal reference guard) on
branch `m0-scaffold`: the new `WorkoutCatalog`, `WorkoutEditor`, `workout-editor-helpers`,
`workout-filter`, `use-workouts`, `workoutsReferencing` guard, `parseSeedWorkouts`, and
the wiring in `App.tsx` / `BlockCatalog.tsx` / `use-blocks.ts`, plus all M5 tests.

**The headline property — reference-by-id with a recursive workout hash — is implemented
correctly and honestly tested.** `buildWorkout`/`workoutHash` hash blockRefs through a
passed-in block-content-hash lookup; the merge (`mergeImport`) recomputes workout hashes
*after* recomputing block hashes (bottom-up), so editing a referenced block changes the
workout's hash. `createdAt` is excluded from the hash and injected at the edge; `buildWorkout`
calls no `Date`/`random`. The reference-semantics test is a genuine before/after over a
changed child-block hash; the createdAt-exclusion test compares two distinct timestamps.

**No CRITICAL issues. No HIGH issues.** Findings: 0 critical, 0 high, 3 medium, 4 low.
`npm run check` PASS (258 tests). `npm run build` PASS (dist + `workouts.json` present,
parses, and its shipped refs `full-body-starter` / `core-finisher` resolve to real seed blocks).

## Findings

### [MEDIUM] Duplicating the same workout twice navigates to a dead (missing) page

**File:** `src/components/WorkoutCatalog.tsx:33-45,99-103`
**Description:** `duplicateWorkout` mints a fresh UUID, appends `" (copy)"` to the name,
persists the copy raw via `setStore` (no dedup at write time), then navigates to the new
id. It does **not** go through `resolveWorkoutSaveTarget`. Duplicating the *same* source
workout twice produces two device workouts with byte-identical content (same name
`"X (copy)"`, same blockRefs, same rests) and therefore the same content hash. On the next
`buildCatalog(seed, device)` merge the second copy dedups onto the first and is dropped, but
`handleDuplicate` already navigated to the second copy's freshly-minted id — which no longer
exists in the merged catalog. The editor then renders the "This workout could not be found"
state. Repro: open Workouts → Duplicate workout X → back to catalog → Duplicate workout X
again → lands on a dead page.
**Impact:** A common action (duplicate, change my mind, duplicate again) strands the user on
a missing-workout page. Data is not lost (the first copy survives), but the navigation target
is wrong.
**Suggested fix:** Route the catalog Duplicate through `resolveWorkoutSaveTarget` (navigate
to the surviving twin, skip the redundant persist), or disambiguate the copy name (e.g.
`" (copy 2)"`) so each duplicate is content-distinct. Note: `BlockCatalog.duplicateBlock`
(M4) has the identical shape, so fix both together if addressed.

### [MEDIUM] Editing a device workout to equal a *different* existing workout dedups it off a dead page

**File:** `src/components/workout-editor-helpers.ts:168-180` (`resolveWorkoutSaveTarget`),
`src/components/WorkoutEditor.tsx:480-498`
**Description:** When editing in place (`editingId !== null && built.id === editingId`)
`resolveWorkoutSaveTarget` always returns `{ shouldPersist: true, targetId: built.id }` and
the form persists under the existing id — correct for the normal case. But if the edit makes
the device workout's content identical to a *different* workout (a seed twin, or another
device workout), the persisted device workout will dedup onto that twin on the next merge
(seed is merged first; device dedups onto it), so its own id disappears from the merged
catalog and the post-save navigation to `editingId` lands on the missing-workout page.
This is the exact edge the M4 review logged as MEDIUM for `resolveBlockSaveTarget`
("Editing a device block to be byte-identical to a different existing block deduplicates it
off a dead page"); M5 carries the same pattern forward. Logged at the same severity for
consistency.
**Impact:** Rare in practice (requires editing a workout into an exact content twin of
another), no data corruption, but the user is left on a dead page after "Save changes".
**Suggested fix:** In the in-place branch, also detect when a *different* entity already
holds `built.contentHash` and either navigate to that twin (skip persist) or refuse with a
user-facing message, as suggested in the M4 report.

### [MEDIUM] `useWorkouts` (and `useBlocks`) re-merge the entire catalog on every render

**File:** `src/components/use-workouts.ts:38-49`
**Description:** `useWorkouts` calls `buildCatalog(seed, deviceCatalog)` directly in the render
body — unmemoized — so the full bottom-up merge + recursive rehash of every exercise, block
and workout runs on every render of `WorkoutCatalog` / `WorkoutEditor` (and `useBlocks` does
the same for `BlockCatalog`). It also returns fresh array references each render, which
defeats the `useMemo(() => blockHashLookup(blocks), [blocks])` in `WorkoutEditor` (the dep
changes identity every render). Pre-existing pattern from M4, now also on the M5 hot path.
**Impact:** Functionally correct; a performance smell, not a bug. Catalog sizes here are
small, so the cost is negligible today, but it grows O(n) per keystroke in the search/editor.
**Suggested fix:** `useMemo` the merge keyed on `[seed, device.exercises, device.blocks,
device.workouts]`. Low urgency.

### [LOW] `validateWorkout` is not enforced on the seed→device "Duplicate to edit" path

**File:** `src/components/WorkoutEditor.tsx:368-387`
**Description:** `handleSave` calls `validateWorkout` before persisting (good), but
`SeedWorkoutView.handleDuplicate` builds and persists directly via `buildWorkout` without
validation. In practice seed workouts always satisfy the invariants (≥1 block, integer
rests), so no malformed device workout can result today. Noted only because the catalog
Duplicate path has the same property.
**Impact:** None today (source is always a valid seed). Would matter if a future malformed
seed were shipped.
**Suggested fix:** None required; optionally assert seed validity at parse time.

### [LOW] `toInt` accepts negative and fractional input into form state

**File:** `src/components/WorkoutEditor.tsx:650-657`
**Description:** The rest `<input type="number" min="0">` `onChange` runs `toInt`, which only
rejects blank/non-finite — it stores `-5` or `15.5` into state unchanged (the `min="0"` is
HTML-only and not enforced for typed/pasted values). These are correctly rejected by
`validateWorkout` at save with a clear message, so nothing bad persists.
**Impact:** Cosmetic — a transient invalid value can sit in the field until Save reports it.
**Suggested fix:** Optionally clamp/floor in `toInt`, or leave validation to do the work
(consistent with the current design).

### [LOW] `parseSeedWorkouts` silently coerces a non-integer or huge rest

**File:** `src/data/seed.ts:249-257`
**Description:** `toSeedWorkout` accepts any finite number for the rests (only clamps
negatives to 0 via `asNumber` + `< 0 ? 0`). A seed authored with `restSecondsBetweenBlocks:
90.5` would be kept as-is, unlike the editor which rejects non-integers. Seed JSON is
authored in-repo, so this is a robustness note, not an exploitable path.
**Impact:** None for the shipped `workouts.json` (integer rests). A future fractional seed
rest would pass through to the run engine (M6).
**Suggested fix:** Floor or reject non-integer rests in `toSeedWorkout` to match the editor's
`isWholeRest` invariant.

### [LOW] Catalog search placeholder advertises block search even when names are loaded lazily

**File:** `src/components/WorkoutCatalog.tsx:209`, `workout-filter.ts:21-35`
**Description:** The search input says "by name or block", and `filterWorkouts` does match by
referenced block name — but only once the seed has loaded (block names come from the merged
`blocks`). Before `seedLoaded`, block-name search silently matches nothing for seed-only
blocks. Minor and self-correcting once the seed resolves.
**Impact:** Negligible; a brief window where block-name search under-matches during load.
**Suggested fix:** None needed.

## Files reviewed

- `src/components/workout-editor-helpers.ts` — `buildWorkout` (pure, id+createdAt injected,
  recursive hash via lookup), `validateWorkout` (rejects blank name, zero blocks, negative
  AND non-integer rests — M4 lesson carried forward), `reorderBlockRef` (clamped, preserves
  duplicates, no throw on empty/single/from===to), `addBlockRef`/`removeBlockRef`,
  `resolveWorkoutSaveTarget` (in-place dead-page edge = MEDIUM above).
- `src/components/WorkoutEditor.tsx` — create/device-in-place/seed-readonly modes; createdAt
  preserved on in-place edit; missing-block placeholder renders without crash and stays
  removable; hooks order safe (only `useWorkouts` before the conditional seed return).
- `src/components/WorkoutCatalog.tsx` — list/search/add/open/remove/duplicate/start-run;
  duplicate-twice dead-page edge = MEDIUM above.
- `src/components/workout-filter.ts` + test — name + optional block-name match; empty query
  returns full list; honest assertions.
- `src/components/use-workouts.ts` / `use-blocks.ts` — subscribe to store, merge seed once;
  re-merge-per-render = MEDIUM above; no infinite-loop / stale-closure (cancelled flag, []dep).
- `src/components/block-references.ts` + test — `workoutsReferencing` spans seed+device,
  dedups a workout referencing a block twice (`includes`, `filter` → at most once), order
  preserved, no false positives. Correct.
- `src/components/BlockCatalog.tsx` — removal guard lists affected workouts and warns; degrades
  to missing placeholder, not silent break. Correct.
- `src/data/seed.ts` + test — `parseSeedWorkouts` never throws on non-array / missing id/name /
  non-array blockRefs / non-string refs / negative or non-finite rests; `buildCatalog`
  recomputes the seed workout hash against merged block hashes (asserted non-empty, not the
  `<<missing>>` sentinel). `asNumber` rejects NaN/Infinity.
- `public/workouts.json` — single seed workout; refs resolve to real `blocks.json` ids; no
  dangling shipped refs; present and parseable in `dist/` after build.
- `src/domain/content-hash.ts`, `src/domain/merge.ts` — re-read for the recursive-hash and
  bottom-up dedup path; workout hashes recomputed after block remap (step 4 before step 5).
- Tests (`workout-editor-helpers.test.ts`, `workout-filter.test.ts`, `block-references.test.ts`,
  `workout-views-smoke.test.tsx`, `seed.test.ts`) — reference-semantics changed-child-hash is a
  true before/after; createdAt-exclusion compares two real timestamps; reorder preserves all
  refs incl. duplicates; validate rejects each bad case; missing-ref hashes deterministically.
  No tautological or never-red assertions found. Untested gaps: the two dead-page dedup edges
  above (MEDIUM #1, #2) and the catalog Duplicate path are not exercised end-to-end.

## Checks

- `npm run check`: **PASS** (tsc + Biome clean; 21 test files, 258 tests pass).
- `npm run build`: **PASS** (dist built; `dist/workouts.json` present, parses, refs resolve
  to `dist/blocks.json` ids `full-body-starter` / `core-finisher`).
- `git status`: clean — no probe or report artifacts beyond this file left untracked.
