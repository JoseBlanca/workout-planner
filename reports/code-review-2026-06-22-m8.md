# Code Review Report — 2026-06-22 (M8 — Polish)

## Summary

Independent final-pass review of milestone M8 (responsive/a11y/sound + wake-lock/empty-states/README polish) plus the two deferred LOGIC fixes: **B1** (consolidated duplicate-naming / dead-page fix via `uniqueCopyName`) and **B2** (memoized merge hooks). I read every changed `src` file, the four new/changed test files, and the surrounding code the diff depends on (`domain/merge.ts`, `lib/use-store.ts`, `data/seed.ts`, `domain/content-hash.ts`, the exercise save path). I ran `npm run check` (PASS, 350 tests) and `npm run build` (PASS — `dist/` with correct `/workout-planner/` base and all three seed JSON files). I also drove a throwaway probe through the **real** `buildCatalog` UI path to confirm the dead-page fix is load-bearing, then deleted it.

**Both B1 and B2 are correct. No staleness regression, no dead-page regression.** Issue counts: **0 CRITICAL, 0 HIGH, 1 MEDIUM, 2 LOW.**

## Findings

### [MEDIUM] `uniqueCopyName` collision-avoidance can be defeated by a stale `existingNames` (residual, not reachable today)

**File:** `src/components/BlockCatalog.tsx:117`, `src/components/WorkoutCatalog.tsx:110` (and the editors' Duplicate paths)
**Description:** `existingNames` is captured from the render-closure merged catalog (`blocks.map((b) => b.name)`), not re-read at click time. If two duplicates of the same source were minted against the *same* names snapshot, both would get `"X (copy)"` → identical content → identical hash → the second dedups onto the first in `mergeCatalog`, and its freshly-minted id is dropped → the dead page the fix targets. My probe confirmed this is the exact failure mode: with two same-named copies, `merged.blocks.some((b) => b.id === "c2")` is `false`.
**Impact:** None in practice. `handleDuplicate` navigates away (`window.location.hash = …`) immediately after persisting, so the catalog cannot mint a second copy without re-rendering with fresh names first; the persist itself reads `storeApi.getSnapshot()` fresh. So the window for a stale snapshot is closed by the navigation. This is a latent fragility, not a live bug.
**Suggested fix:** Optional hardening — derive `existingNames` from `storeApi.getSnapshot()` + seed at click time (same source of truth the persist uses), so the helper is robust even if the navigate-away invariant ever changes. Acceptable to leave as-is for M8.

### [LOW] Wake-lock paused-run behavior is intentional but undertested

**File:** `src/components/RunView.tsx:111`, `src/lib/use-wake-lock.ts:54`
**Description:** `useWakeLock(steps.length > 0 && run.status !== "finished")` holds the lock during a *paused* run too (per the comment). The pure `shouldHoldWakeLock` truth table is tested, but the effect's acquire/release/re-acquire-on-visibilitychange plumbing is only manually verified. The logic reads correctly: `cancelled` guards a late `request().then` (no setState-after-unmount — it stores into a local `sentinel`, not React state), promise rejections are swallowed, `onVisibility` drops the handle when hidden (browser auto-releases) and re-acquires when visible, and cleanup removes the listener and releases. No churn: dep array is `[active]` only.
**Impact:** None observed; behavior matches spec §5.1. Just lower automated coverage on the imperative path.
**Suggested fix:** None required.

### [LOW] `__resetAudioForTest` ships in the production bundle

**File:** `src/lib/sound.ts:108`
**Description:** A `TEST-ONLY` export of `__resetAudioForTest` is included in `src/`, so it is tree-shakeable but technically reachable in the prod build. The shared-AudioContext refactor itself is sound: lazy `cachedContext` (`null | undefined` tri-state distinguishes "unavailable" from "not yet tried"), resumes a suspended context inside the try, handles repeated cues (probe-confirmed via the new "reuses the shared AudioContext" test), and never throws.
**Impact:** Negligible (one tiny no-op export). The existing sound tests were updated correctly — they now assert the two-note chime (`start`/`stop` called twice) and context reuse, which are real, falsifiable assertions.
**Suggested fix:** None required; a `/* @__PURE__ */` or test-only module split is overkill here.

## Verification of the headline fixes

**B1 — `uniqueCopyName` & dead-page fix: CORRECT.**
- Sequence verified: `"X (copy)"` → `"X (copy 2)"` → `"X (copy 3)"`; gaps filled (first free numbered slot); order-independent (uses a `Set`); base already ending in `(copy)` handled (`"Legs (copy) (copy)"`); empty `existingNames` and empty base both fine. The `for (let n = 2; ; n++)` loop is unbounded-but-guaranteed-to-terminate (finite `taken` set), no infinite-loop risk.
- It can never return a name already in `existingNames` (every candidate is membership-checked before return) — so it cannot reintroduce a content collision *given a correct `existingNames`*.
- Wired from the MERGED catalog in all four sites (BlockCatalog, WorkoutCatalog, BlockEditor `SeedBlockView`, WorkoutEditor `SeedWorkoutView` — all now receive the full `blocks`/`workouts` list). Name is part of the block/workout content hash (`content-hash.ts:93,114`), so two distinctly-named copies get distinct hashes and **both ids survive** `mergeCatalog`/`buildCatalog`. Confirmed by the committed `duplicate-dead-page.test.ts` (drives real `buildBlock`/`buildWorkout` + `mergeCatalog`, asserts both ids present) AND by my throwaway probe through the real `buildCatalog` UI path.
- **No regression to the exercise editor:** `uniqueCopyName` is NOT imported by `ExerciseCatalog`/`ExerciseEditor`; the immutable "Save as new" path still dedups an unchanged exercise onto its twin via `resolveSaveTarget`. Confirmed by grep.

**B2 — memoized merge: CORRECT, no staleness regression.**
- `useMemo(..., [seed, device])` where `device = useStore()`. `use-store.ts` replaces the snapshot *reference* (`snapshot = next` in `setStore`; `snapshot = load(...).data` in `refresh`) on every change and returns the stable reference otherwise — exactly the `useSyncExternalStore` contract. So the memo recomputes when device data changes or the seed loads, and is cached otherwise. The snapshot is never mutated in place, so the memo cannot go stale. Behavior is identical to before, just cached.

**a11y correctness:** `role="progressbar"` carries `aria-valuemin/max/now` (valid); `role="timer"` with explicit `aria-live="off"` (sensible — avoids per-second SR spam, matches the implicit default); `role="toolbar"` with label on the controls; `aria-current="page"` only on the active nav link (driven by `sectionOfRoute`, with run mapped under workouts). `document.title` effect is keyed on `[route]` — no loop. No button lost `type="button"`; the brand became an `<a href>` (navigates, doesn't submit). No lying labels (`aria-label` strings match the visible control/value).

**EmptyState branches:** correct ordering — `!loaded` → loading; `hasAny` → no-match (no create CTA, catalog isn't empty); else → empty + create action. The smoke test pins all three. The key subtlety (empty catalog WITH active search → still shows "no match" because `hasAny` is computed from the unfiltered list, not the filtered `visible`) is handled correctly at each call site (`exercises.length > 0`, etc.).

## Files reviewed

- `src/components/duplicate-name.ts` — `uniqueCopyName` logic, termination, collision-avoidance (correct)
- `src/components/{BlockCatalog,WorkoutCatalog,BlockEditor,WorkoutEditor}.tsx` — Duplicate wiring uses merged-catalog names (correct)
- `src/components/{use-exercises,use-blocks,use-workouts}.ts` — memo deps `[seed, device]` (correct, no staleness)
- `src/lib/use-store.ts` — confirmed snapshot reference is replaced, never mutated (B2 premise holds)
- `src/domain/merge.ts`, `src/data/seed.ts`, `src/domain/content-hash.ts` — dedup-by-hash + name-in-hash (B1 premise holds)
- `src/lib/use-wake-lock.ts` — feature-detect, no-throw, cleanup, no setState-after-unmount (correct)
- `src/lib/sound.ts` — shared AudioContext, suspended-resume, repeat-safe (correct)
- `src/components/RunView.tsx`, `src/components/App.tsx` — a11y roles/attrs, title/nav, routing intact (correct)
- `src/components/EmptyState.tsx` — three-branch logic (correct)
- `tests/components/duplicate-dead-page.test.ts` — real build+merge, asserts both ids survive (strong, falsifiable)
- `tests/components/duplicate-name.test.ts` — full sequence + gap-fill + edge bases (strong)
- `tests/components/empty-state-smoke.test.tsx` — all three branches (strong)
- `tests/lib/use-wake-lock.test.ts` — decision truth table (covers the pure logic; effect untested)
- `tests/lib/sound.test.ts` — two-note chime + context reuse (strengthened, falsifiable)

## Checks

- `npm run check`: **PASS** (tsc + Biome clean; 350 tests pass, 32 files)
- `npm run build`: **PASS** (`dist/` produced; base `/workout-planner/` correct; seed `blocks.json`, `workouts.json`, `exercises/exercises.json` all present)
- Throwaway probe (dead-page through real `buildCatalog`; collision-when-stale): both PASS, then deleted. `git status` shows only this report.
