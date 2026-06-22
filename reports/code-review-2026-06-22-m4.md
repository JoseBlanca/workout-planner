# Code Review Report — 2026-06-22 (M4 — Blocks)

## Summary

Independent adversarial review of milestone M4 (block catalog + editor + exercise-removal
reference guard) in `workout-planner`. Reviewed every changed `src/` file and all M4 tests,
traced the content-hash/reference flows end to end, and ran a throwaway probe to confirm the
dedup-on-display edge. `npm run check` PASS, `npm run build` PASS (dist + parseable
`blocks.json`/`workouts.json`), 203 tests green.

The implementation is solid: the recursive block hash, missing-reference sentinel, in-place
device edit (same id + recomputed hash), seed "Duplicate to edit" with the `(copy)` suffix, the
reorder/validate helpers, and the removal guard all behave per spec §4/§5/§6.1/§7.1/§7.3.

**No CRITICAL issues. No HIGH issues.** Findings: 0 critical, 0 high, 3 medium, 3 low.

## Findings

### [MEDIUM] Editing a device block to be byte-identical to a *different* existing block deduplicates it off a dead page

**File:** `src/components/block-editor-helpers.ts:165` (`resolveBlockSaveTarget`); manifests in
`src/components/use-blocks.ts:46` (`buildCatalog` on display).
**Description:** `resolveBlockSaveTarget` correctly persists an in-place edit under its own id
even when a content twin exists (`editingId !== null && built.id === editingId` →
`shouldPersist:true`). But persistence is only half the flow. On the **next render** `useBlocks`
re-runs `buildCatalog(seed, device)`, which dedups blocks by content hash. If device block `X`
was edited to match device block `Y`, the merge keeps only the first (`Y`) and drops `X`.
`handleSave` then navigates to `X`'s id (`navigateTo(target.targetId)`), landing on a block that
no longer appears in the merged catalog. Verified with a probe: two device blocks with identical
content merged down to one (`merged.blocks.length === 1`, surviving id `y`); the editor would
navigate to the dropped `x`.
**Impact:** User edits a block, clicks Save, and is dropped onto a "block not found / create a
new one" page even though the save "succeeded" — confusing, looks like data loss. The device
store still holds both, so no permanent corruption, but the merged view silently hides one. Any
workout that referenced `X` by id (M5) would also resolve to a now-hidden block.
**Suggested fix:** In `resolveBlockSaveTarget`, when editing in place and a *different* block has
the same content hash, either (a) redirect to the surviving twin and skip persisting (treat it
like the create/dup dedup case), or (b) detect the collision and refuse with a user-facing
"identical to block N" message. Option (a) is the spec-consistent merge behavior.

### [MEDIUM] `validateBlock` accepts non-integer sets / reps / seconds / rest

**File:** `src/components/block-editor-helpers.ts:95` (`validateBlock`, `isValidMetric`)
**Description:** Validation only checks finiteness and lower bounds (`sets >= 1`,
`reps/seconds >= 1`, `rest >= 0`). It never requires integers. The editor's `toInt` (misnamed —
it is `Number(...)`, `BlockEditor.tsx:398`) happily parses `2.5`, and the `min` attributes on the
number inputs are advisory only. So a user can save a block with `2.5` sets, `10.5` reps, or
`30.5` seconds.
**Impact:** Fractional sets/reps are nonsensical for a workout and will mishandle step expansion
in the run view (M6) — e.g. `2.5` sets has no defined meaning when the state machine iterates
sets. Silent bad data that only surfaces later.
**Suggested fix:** Add `Number.isInteger(...)` checks to `validateBlock` for `sets` and the
metric value (reps/seconds), and/or use `Math.trunc`/`parseInt` in the editor input handlers.

### [MEDIUM] Changing an item's metric kind discards the entered value

**File:** `src/components/BlockEditor.tsx:309` (`setMetricKind`)
**Description:** `setMetricKind` hard-resets to `{reps:10}` or `{seconds:30}` regardless of the
value the user already typed. Toggling reps↔time (e.g. to fix an accidental kind) silently wipes
a carefully entered count back to the magic default.
**Impact:** Data-entry annoyance / surprise value loss; the discarded `10`/`30` are also
unexplained magic numbers duplicated from the `DEFAULT_REPS`/`DEFAULT_TIME_SECONDS` constants in
`block-editor-helpers.ts` (they are not imported here, so they can drift).
**Suggested fix:** Carry the current numeric value across the kind switch (clamp to ≥1), or at
least reuse the exported `DEFAULT_REPS` / `DEFAULT_TIME_SECONDS` constants instead of inlining
`10`/`30`.

### [LOW] `useBlocks` re-merges and re-hashes the whole catalog on every render

**File:** `src/components/use-blocks.ts:46`
**Description:** `buildCatalog(seed, deviceCatalog)` runs unmemoized on every render, and
`deviceCatalog` is a fresh object literal each time. `buildCatalog` → `mergeCatalog` folds each
source and then does an extra `mergeImport(acc, EMPTY_CATALOG)` purely to recompute unresolved
refs (`merge.ts:261`), recomputing every exercise/block/workout content hash each pass. The
returned `blocks`/`exercises` arrays also have a new identity every render.
**Impact:** Negligible for the small seed catalog, but it is wasted work and the changing array
identity defeats memoization in consumers (`BlockCatalog`, `BlockEditor`). Not an algorithmic
problem, so low.
**Suggested fix:** `useMemo` the merge on `[seed, device.exercises, device.blocks,
device.workouts]`.

### [LOW] `mergeCatalog` runs a redundant extra merge pass solely for `unresolved`

**File:** `src/domain/merge.ts:261`
**Description:** After folding all sources, `mergeCatalog` calls
`mergeImport(acc, EMPTY_CATALOG)` again just to collect `unresolved` refs, duplicating all the
dedup/hash work. (Pre-existing from M1, but exercised on the M4 hot path via `useBlocks`.)
**Impact:** Doubles the final merge cost; minor. Noted for completeness.
**Suggested fix:** Extract the unresolved-ref detection into a small pure function over the
accumulated catalog and call it directly instead of re-merging.

### [LOW] Two distinct items both referencing *missing* exercises collapse to the same child hash

**File:** `src/domain/content-hash.ts:88` (`blockHash`) + `:23` (`MISSING_REF`)
**Description:** Every unresolved exercise ref resolves to the single fixed `MISSING_REF`
sentinel. Two blocks that differ *only* in which (now-deleted) exercise an item points at hash
identically and would dedup. This is correct and deterministic per the design (the spec only
requires determinism + no crash for missing refs), but worth recording: after deleting two
different exercises, two otherwise-identical blocks become indistinguishable to the merge.
**Impact:** Practically unreachable through the M4 UI (the picker and hash lookup are built from
the same merged `exercises` list, so a freshly-built block never has an unresolvable ref). Only
arises post-deletion of referenced exercises. No crash, no corruption — informational.
**Suggested fix:** None needed for M4; if it ever matters, fold the missing id into the sentinel
(e.g. `<<missing:${id}>>`) so distinct dangling refs stay distinct.

## Adversarial checklist results

- **Content hash / reference semantics:** Block hash is recursive over the *merged* exercises'
  content hashes (`exerciseHashLookup` in both `BlockCatalog.tsx:19` and `BlockEditor.tsx:40`
  build id→contentHash from the merged `exercises`). In-place device edit persists same id with a
  recomputed hash (`resolveBlockSaveTarget` + `handleSave` map-replace by id) — verified by the
  helper test at `block-editor-helpers.test.ts:204`. Seed-race: not reachable — the picker and the
  lookup are built from the same `exercises` array, so the user can only add exercises that are in
  the lookup. The one residual edge (edit-to-match-a-different-block) is the MEDIUM above.
- **`reorderItem` bounds:** clamps both indices, copies the array, guards `moved === undefined`
  for the empty list; first-up/last-down/`from===to` are no-ops; never drops or duplicates.
  Verified.
- **`validateBlock`:** rejects blank/whitespace name, zero items, sets<1, NaN/Infinity sets,
  reps/seconds<1, negative rest; accepts zero rest. Called before every save
  (`BlockEditor.tsx:178`). Gap: non-integers (MEDIUM above).
- **`defaultItemFor`:** prefills sets/metric/rest from defaults, falls back to constants, picks a
  time metric for a time-natural exercise without a default. Inputs write back to form state
  correctly via `updateItem`. Verified.
- **Missing-reference handling:** `ItemRow` renders a clearly-marked "Missing exercise" + badge,
  no crash, item still removable/reorderable; hash stays deterministic via the sentinel. Verified.
- **Exercise-removal guard:** `blocksReferencing` spans seed+device, dedups a block referencing
  the exercise twice (`some`), no false positives; the catalog warns and lists affected block
  names before removal. Verified.
- **`parseSeedBlocks`:** rejects non-array, missing id/name, non-array/empty items, all-malformed
  items, bad metrics — never throws; leaves a placeholder hash recomputed by the merge against
  merged exercise hashes. `public/blocks.json` slugs (`push-up`, `squat`, `plank`,
  `mountain-climber`) all exist in `exercises.json` — no dangling shipped refs.
- **`(copy)` suffix:** applied consistently in both `BlockCatalog.duplicateBlock` and
  `BlockEditor.SeedBlockView.handleDuplicate`, so a pristine duplicate is genuinely new and
  reachable (not deduped to the seed).
- **Type safety:** no `any`; `as` limited to the documented `"" as ContentHash` placeholder
  (immediately overwritten) and `MISSING_REF`; array access guarded; `assertNever` present in the
  hash/route switches. Clean.
- **Tests:** assert real outcomes (reorder preserves items, edit recomputes a *different* hash,
  validate rejects each bad case, dedup keeps one). No tautologies found. Untested gaps: the
  edit-to-match-a-different-block dedup path (MEDIUM #1) and non-integer validation (MEDIUM #2).

## Files reviewed

- `src/components/block-editor-helpers.ts` — defaults/validate/reorder/buildBlock/save-target
- `src/components/block-filter.ts` — name + contained-exercise search; empty query passthrough
- `src/components/block-references.ts` — removal reference guard
- `src/components/use-blocks.ts` — merged catalog hook; re-merge-per-render (LOW)
- `src/components/BlockCatalog.tsx` — list/search/add/open/remove/duplicate
- `src/components/BlockEditor.tsx` — seed view + editable form + item rows; metric-kind reset (MEDIUM)
- `src/components/ExerciseCatalog.tsx` — removal guard wiring
- `src/data/seed.ts` — parseSeedBlocks / buildCatalog / loadSeed
- `src/domain/content-hash.ts`, `src/domain/merge.ts` — recursive hash + dedup (re-read for M4 paths)
- `public/blocks.json` — seed templates, slugs verified
- `tests/components/block-*.test.ts(x)`, `tests/data/seed.test.ts` — coverage / can-fail check

## Checks

- `npm run check`: **PASS** (tsc + Biome clean; 203 tests pass)
- `npm run build`: **PASS** (dist emitted; `blocks.json` present and parses)
