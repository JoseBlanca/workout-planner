# Code Review Report — 2026-06-22 — M7 (Settings: export / import / clear)

## Summary

Independent adversarial review of milestone M7 (`src/lib/export-import.ts`,
`src/components/Settings.tsx`, plus the `App.tsx`/`vite.config.ts`/`vite-env.d.ts`
wiring and the two test files). The risky path — untrusted/hand-edited file import —
was probed directly with a throwaway test (since deleted).

The core machinery is sound: the round-trip is a genuine no-op (a REAL app-built
device exercise round-trips with a byte-identical recomputed `contentHash`, so dedup
fires), reference remap-on-dedup works, malformed/old/newer/partial files are handled
without throwing and with specific errors, huge base64 survives, and there is **no**
prototype-pollution exposure. Device-only export is correct and the store holds
device data only (no seed leak). `__APP_VERSION__` resolves in `npm run build`.

One **HIGH** finding: the import validator does not enforce the M4 integer/positive
invariant on metrics and counts, so a hand-edited file (the stated use case) can
inject fractional sets, negative reps, and fractional/negative defaults that the
editor would have rejected. Plus medium/low notes.

Issue counts: 0 CRITICAL, 1 HIGH, 2 MEDIUM, 2 LOW.

## Findings

### [HIGH] Import bypasses the M4 integer/positive invariant for metrics and counts

**File:** `src/lib/export-import.ts:88-99` (`asSetMetric`), `:168-188`
(`toImportBlockItem`), `:135-165` (`toImportExercise` via `asNumber`).

**Description:** The block-editor validator (`block-editor-helpers.ts:87-118`,
the M4 invariant) requires `Number.isInteger(sets) && sets >= 1`, integer reps/seconds
`>= 1`, and integer rest `>= 0`. The import path is far more lenient:

- `asSetMetric` accepts any finite `number` for `reps`/`seconds` — no integer check,
  no `>= 1` floor, no `>= 0` floor. Negative and fractional metrics pass.
- `toImportBlockItem` checks only `sets < 1` and `rest < 0`; it never checks
  `Number.isInteger`. `sets: 2.5` passes.
- `asNumber` (used for `defaultSets`, `defaultRestSeconds`) only checks
  `Number.isFinite`; fractional/negative defaults pass into the exercise.

Verified with a throwaway probe: importing
`{sets: 2.5, metric: {kind:"reps", reps:-3}, restSecondsBetweenSets:0}` yields the
item **verbatim** (`{"sets":2.5,"metric":{"kind":"reps","reps":-3},...}`), and
`defaultSets: 2.5` is stored verbatim on the exercise.

**Impact:** A hand-edited or third-party import file silently introduces data the app
itself forbids. The damage surfaces at run time (M6 `expand.ts:224`):
`for (setNumber = 1; setNumber <= item.sets; ...)` with `item.sets = 2.5` emits 2
sets but labels them "Set 2 of 2.5"; negative reps render as "-3 reps" in a set step
and feed the rep counter / timer with nonsense. Spec §6.1 states a hand-edited file
is a supported workflow, so this is a real robustness gap, not a theoretical one.
Severity is HIGH rather than CRITICAL because the run view is render-safe (no crash)
and import is semi-trusted.

**Suggested fix:** Make the import validators enforce the same invariant as M4 (reuse
the predicate, don't duplicate it): in `asSetMetric` require
`Number.isInteger && >= 1`; in `toImportBlockItem` require `Number.isInteger(sets)`;
add an integer guard (and a sensible floor) for `defaultSets`/`defaultRestSeconds`.
Decide drop-vs-clamp explicitly and document it. Add a test asserting a fractional /
negative metric is dropped or rejected.

### [MEDIUM] Round-trip-dedup test never exercises a real app-built entity

**File:** `tests/lib/export-import.test.ts:24-101, 261-279`.

**Description:** The fixtures (`exercise()`, `buildBlockWithRefs()`,
`buildWorkout()`) recompute the hash with the same `exerciseHash`/`blockHash`/
`workoutHash` the parser uses, so the round-trip-is-a-no-op test is true *by
construction* — it would still pass even if `buildExercise`'s field projection
diverged from `toImportExercise`'s (e.g. one trimmed a field, handled an optional
differently, or ordered tags differently). The genuinely load-bearing property —
"the hash a real store entity carries equals the hash `parseImport` recomputes" — is
never asserted.

**Impact:** A future change to `buildExercise`/`buildBlock` field handling that
breaks dedup (causing re-import to DUPLICATE rather than dedup — a data-integrity
bug) would not be caught by this suite. (I verified the property currently HOLDS via
a throwaway probe using `buildExercise`; the gap is in the test coverage, not the
current code.)

**Suggested fix:** Add a round-trip test that builds the device entity via the app's
own `buildExercise` / `buildBlock` / `buildWorkout` helpers, exports, parses, and
asserts the recomputed hash equals the original AND that `applyImport` into the same
store reports `added: 0, deduped: N`.

### [MEDIUM] No test covers prototype-pollution, fractional metrics, or `currentRun` preservation/clear

**File:** `tests/lib/export-import.test.ts`, `tests/components/settings-smoke.test.tsx`.

**Description:** The adversarial inputs flagged as risky are untested: a `__proto__`
key in an imported entity (I confirmed it is SAFE — `JSON.parse` makes it an own
property and the spread does not reach `Object.prototype` — but there is no
regression test pinning that), fractional/negative metrics (the HIGH above), and the
Settings behaviors that are "verified manually": that clear resets `currentRun` to
null, that import preserves `currentRun` via `...current`, and that the parse-error /
save-error feedback branches render. The smoke test only asserts the three controls
exist and the version line renders; it never drives import, clear, or an error path.

**Impact:** The most security/integrity-sensitive paths rely on manual verification,
which rots. A future refactor (e.g. replacing the JSON object spread with
`Object.assign` onto a non-null-prototype object, or changing the clear payload) could
silently regress without a red test.

**Suggested fix:** Add unit tests for the `__proto__` case and the
fractional/negative-metric case in `export-import.test.ts`; add a component test (or a
thin handler-level test) asserting clear yields `currentRun: null` and that a
`parseImport` error surfaces as the error banner.

### [LOW] `dataUrlToBlob` uses `fetch(dataUrl)` for image re-hydration

**File:** `src/components/Settings.tsx:40-43, 91-98`.

**Description:** Pasted-image bytes are re-written to IndexedDB by `fetch`-ing the
data URL and taking `.blob()`. It is best-effort (`.catch(() => undefined)`) and
fire-and-forget, so a failure is harmless, but routing a same-document base64 decode
through the network `fetch` API is indirect, and in environments with a restrictive
`connect-src` CSP, `fetch('data:...')` can be blocked. The smoke test only passes
because it stubs `fetch` to reject and the error is swallowed.

**Impact:** Under a strict CSP, imported pasted images may silently fail to rehydrate
to IndexedDB (the dataUrl still lives in localStorage, so the image isn't lost, just
not cached). Low impact, but an avoidable dependency on `fetch`.

**Suggested fix:** Decode the base64 directly (`atob` + `Uint8Array` → `new Blob`)
instead of `fetch`, or at least document the CSP assumption.

### [LOW] In-progress run can dangle if a re-import renames a workout id via collision

**File:** `src/components/Settings.tsx:80-85`; `src/domain/merge.ts:71-82`
(`freeId`).

**Description:** Import preserves `currentRun` (`...current`). `currentRun.workoutId`
points at a workout id. In the normal round-trip the workout dedups onto its stable
id, so the run stays valid. But if an imported workout has NEW content under an id
that collides with an existing different-content workout, `freeId` mints a new id and
the run's `workoutId` is untouched — not a corruption (the run view treats a missing
workout as render-safe per M6), just a stale reference.

**Impact:** Very narrow edge case; no crash, no data loss. Noted for completeness.

**Suggested fix:** None required; optionally null out `currentRun` on import if its
`workoutId` is no longer present in the merged catalog.

## Things checked and found CORRECT (no finding)

- **Round-trip hash integrity (CRITICAL class):** `buildExport` keeps stored hashes,
  `parseImport` recomputes them; both use the identical `content-hash.ts` projection
  and the same "spread only present optionals" pattern under
  `exactOptionalPropertyTypes`. A real `buildExercise`-built entity round-trips with
  an equal recomputed hash, so dedup fires (probed and confirmed: `added: 0,
  deduped: 1`).
- **Reference remap (CRITICAL class):** `mergeImport` remaps block `exerciseId` /
  workout `blockRefs` onto deduped existing ids; tested at
  `export-import.test.ts:309-354`. A partial import (block referencing an exercise in
  the store but not the file) resolves via the merged-catalog id set; a truly missing
  ref is reported in `unresolved`, never dropped or thrown.
- **Malformed/hostile import:** non-JSON, array/number/string/null payloads, missing
  / non-numeric / newer `schemaVersion`, missing-id/name entries, empty/non-array
  `items` / `blockRefs`, and 200 KB+ base64 are all handled with specific `{ok:false}`
  errors or safe drops — never a throw.
- **Prototype pollution:** `{"__proto__":{...}}` in an entity does not pollute
  `Object.prototype` (probed). `isObject` + object spread are safe here.
- **Device-only export:** `buildExport` filters `source === "device"` for all three
  lists (tested). The persisted store holds device data only (`store.ts`), so import/
  clear never touch seed templates; no seed leak into the persisted catalog.
- **Clear:** `window.confirm` gates it; `setStore(DEFAULT_STORE)` resets everything
  INCLUDING `currentRun` (DEFAULT_STORE.currentRun is null); image blobs are
  best-effort deleted by id; a failed save surfaces an error and does not silently
  half-clear (the store snapshot only advances on `save.ok`).
- **Export IO:** object URL is created and revoked; filename
  `workout-planner-export-YYYY-MM-DD.json` is sane; `setStore` failure on import
  surfaces an error; `file.text()` rejection is caught.
- **Type safety / build:** `__APP_VERSION__` is declared (`vite-env.d.ts`) and defined
  (`vite.config.ts`); it resolves to `0.1.0` in `npm run build` (no unresolved token
  in the bundle). `PLACEHOLDER_HASH = "" as ContentHash` is an intentional, documented
  placeholder always overwritten before return. `assertNever` guards the feedback
  union.

## Files reviewed

- `src/lib/export-import.ts` — full read; probed import leniency, hash recompute,
  prototype pollution, version/shape guards.
- `src/components/Settings.tsx` — export/import/clear edge IO, feedback union,
  currentRun handling, image rehydration.
- `src/components/App.tsx` — Settings wiring; Placeholder removal (ReactNode still
  used, check green).
- `src/vite-env.d.ts`, `vite.config.ts` — `__APP_VERSION__` define; confirmed it
  resolves in build.
- `src/domain/merge.ts`, `src/domain/content-hash.ts`, `src/lib/hash.ts` — the dedup /
  remap / canonicalization the M7 path reuses.
- `src/components/exercise-editor-helpers.ts`, `block-editor-helpers.ts`,
  `src/domain/expand.ts` — to verify the import-built hash matches the app-built hash
  and to assess the fractional/negative-metric blast radius.
- `tests/lib/export-import.test.ts` — strong on malformed/round-trip/remap but
  round-trip uses self-built fixtures (MEDIUM above); no fractional/proto-pollution
  coverage.
- `tests/components/settings-smoke.test.tsx` — presence-only smoke; import/clear/error
  paths "verified manually".

## Checks

- `npm run check`: **PASS** (Biome clean; tsc clean; 327 tests, 28 files passed).
- `npm run build`: **PASS** (`__APP_VERSION__` resolves to `0.1.0`; no unresolved
  token in the emitted bundle).
- Throwaway probe added and **deleted**; `git status` shows only this report untracked.
