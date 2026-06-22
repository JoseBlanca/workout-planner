# Code Review Report — 2026-06-22 (M6 — Run)

## Summary

Adversarial review of milestone M6 (the RUN view): `expand.ts`, `run.ts`, `use-countdown.ts`,
`sound.ts`, `RunView.tsx` and their tests. The run state machine, the timestamp-based countdown,
and the sound cue are correct and well-tested — I tried hard to break the state machine (happy
path, skip, prev/next bounds, pause/resume, finish idempotence, empty steps, out-of-range resume)
and the countdown (fire-once-at-zero, no-drift, pause/resume off the run flag, no-fire-after-unmount,
auto-start-while-paused) and found no defects in those modules. One real correctness bug exists in
`expand.ts` for a degenerate (but reachable) input.

Counts: **CRITICAL 0, HIGH 1, MEDIUM 2, LOW 2.**

`npm run check`: PASS (304 tests). `npm run build`: PASS.

## Findings

### [HIGH] An item with `sets === 0` produces a leading / trailing / orphan rest step

**File:** `src/domain/expand.ts:210-227` (the `items.forEach` loop), with `restBetweenItems` at
`:164` and `restBetweenSets` at `:184`.

**Description:** The between-items rest is pushed whenever `itemIndex > 0`, independent of whether
the previous item or the current item actually emit any *set* steps. The per-item loop
`for (let setNumber = 1; setNumber <= item.sets; ...)` emits zero set steps when `item.sets === 0`,
but the boundary rest for that item (and around it) is still inserted. Reproduced with a throwaway
probe (since deleted):

- One block, two items, `restSecondsBetweenExercises = 60`, **first** item `sets = 0`, second
  `sets = 1`:
  - Expected: `["set"]` (or, defensibly, the zero-set item ignored entirely with no rest).
  - Actual: `["rest", "set"]` — a **leading rest as step 0**, violating the module's stated
    invariant ("the first step never has a leading rest", `expand.ts:17-18`).
- Same block but **second** item `sets = 0`:
  - Actual: `["set", "rest"]` — a **trailing rest as the last step** ("the last step never has a
    trailing rest").

Were the zero-set item in the middle of three, you would get a rest with sets that don't bracket it
correctly (two rests in a row around the empty item).

**Impact:** The run opens (or ends) on a Rest countdown for an exercise that has no sets, or shows
back-to-back rests. The reducer then treats step 0 (a rest) as the current step; a leading rest is
auto-started by `RestCard`, so the user lands on a countdown before doing anything. `sets >= 1` is a
validation rule, but there is no schema-validation layer on **seed JSON or imported files**
(`src/domain` has no validator; only the editor UI enforces it), so a hand-authored or imported
workout can reach `expandWorkout` with `sets = 0`. Spec §9 requires malformed data to degrade
gracefully, not produce a structurally invalid step list.

**Suggested fix:** Skip the boundary rest when an item contributes no set steps — e.g. compute the
between-items rest against the *previous item that actually emitted a set* (track a "last emitting
item"), or short-circuit `if (item.sets <= 0) return;` at the top of the per-item body before the
boundary rest is pushed. A test asserting the exact `["set"]` / no-leading-rest sequence for a
`sets = 0` item would have caught this.

### [MEDIUM] `next` / `prev` are not guarded against `finished` / `paused` status

**File:** `src/domain/run.ts:103-106`.

**Description:** `next` and `prev` move the cursor with no status check. On a `finished` run they
mutate `currentStepIndex` while leaving `status: "finished"` (they neither re-finish nor un-finish —
but they do silently move a finished cursor). On a `paused` run they move the index while paused.
Contrast with `completeSet`/`skip`/`pause`/`resume`/`finish`, which all early-return on the wrong
status.

**Impact:** Low in practice because `RunView` renders `FinishedView` once `status === "finished"`
(so the Prev/Next buttons are unreachable then), and the prompt's "don't change status" requirement
is technically met. But the reducer is documented as "the single source of truth" and tested in
isolation; a future caller (or a test) dispatching `next` on a finished run gets a finished run with
a moved index, which is a surprising, undefined-ish state. The existing tests never exercise
`next`/`prev` against a finished or paused run, so this is unverified behavior.

**Suggested fix:** Either early-return from `next`/`prev` when `status !== "running"`, or document
explicitly that manual navigation is status-agnostic and add a test pinning the chosen behavior.

### [MEDIUM] `RunView` lets a paused run advance via Done / Skip-timer / Skip-rest

**File:** `src/components/RunView.tsx:133-143` (StepCard always rendered) and `:238-247`
(`RepsSet` "Done").

**Description:** When the run is paused, `RunControls` shows Resume, but the `StepCard` is still
mounted and interactive. For a reps set the "Done" button stays clickable and dispatches
`completeSet` (which the reducer honors regardless of pause — it only guards against `finished`), so
a paused run advances. For a rest/time step the countdown is frozen, but the "Skip rest"/"Skip
timer" button still dispatches and advances. Pause therefore does not actually pause a reps set or
block a manual skip.

**Impact:** UX/correctness mismatch with the spec's Pause semantics (§7.5) — "Pause" implies the
session is held. The persisted run can advance while the user believes it is paused. Not data loss,
but it undermines the pause feature for the most common step type (reps).

**Suggested fix:** Disable the Done / Skip buttons (or short-circuit the handlers) while
`run.status === "paused"`, or have the reducer reject `completeSet`/`skip` when paused.

### [LOW] `persistRun` reads `storeApi.getSnapshot()` inside an effect rather than the subscribed value

**File:** `src/components/RunView.tsx:39-45`, `:98-102`.

**Description:** The mirror effect calls `persistRun(run)`, which reads `storeApi.getSnapshot()`
imperatively and guards with `current.currentRun === run` before writing. This is correct and
loop-free (the effect dep is the local `run`, not the store), but it duplicates store state read
paths: the component also calls `useStore()` for `persisted`. The identity guard is the only thing
preventing redundant writes, and it works because `dispatch` returns a new object only on real
changes. It's fragile if a future change makes `runReducer` return a fresh object for a no-op.

**Impact:** None today; flagged as a maintainability hazard. The reducer's no-op branches correctly
return the same reference (e.g. `return state`), so `setRun` bails via React's bailout and the effect
doesn't re-run — but `finish`/`abort` on an already-finished run also `return state`, so this relies
on every no-op returning the identical reference. It does, currently.

**Suggested fix:** Optional — leave as is, or assert the reducer's no-op-returns-same-reference
invariant in a test so a future regression is caught.

### [LOW] `TimeSet` Start/Skip button toggle relies on `remaining === seconds`

**File:** `src/components/RunView.tsx:263`.

**Description:** The "Start" vs "Skip timer" button is chosen by
`!countdown.running && countdown.remaining === seconds`. After a countdown ends, `remaining` is `0`,
so the Start button is correctly hidden; before start it is `seconds`. This is fine, but it couples
the button state to a derived numeric equality rather than an explicit "not yet started" flag. If
`seconds === 0` ever reached here (zero-second time set), `remaining` would be `0` from the start and
`running` false, so neither the Start branch (`remaining === seconds` → `0 === 0` true → shows Start)
nor a sensible auto-complete happens — the user must tap Start on a 0s timer. Edge only; reps/time
metrics with 0 are not expected, and rests of 0 are omitted upstream.

**Impact:** Cosmetic edge case for a 0-second time set.

**Suggested fix:** Track an explicit `started` boolean in the countdown surface, or skip rendering a
time set whose `seconds <= 0`.

## Files reviewed

- `src/domain/expand.ts` — hand-computed step sequences for single set, multi-set, multi-exercise
  (exercise-boundary rest), multi-block (block-boundary rest, no double rest), zero-rest omission at
  all three levels, missing-block / missing-exercise / two-adjacent-missing, missing-in-middle, and
  the `nextExerciseName` peek (correct for both between-sets and between-items). All correct **except
  the `sets === 0` orphan/leading/trailing rest** (HIGH above). No leading/trailing rest for valid
  inputs; rest precedence (block > exercise > set) correct.
- `src/domain/run.ts` — traced full happy path (finishes at exactly the last step, completed indices
  ascending and de-duped), skip (no mark, last-step finishes), prev/next clamp, pause/resume,
  finish/abort idempotence, completeSet/skip on finished (no-op), empty steps (no throw, finishes),
  resume from persisted mid-run. `assertNever` on the action union. Only `next`/`prev` lack a status
  guard (MEDIUM).
- `src/lib/use-countdown.ts` — drift-free (remaining derived from `endsAt − Date.now()`, `Math.ceil`
  rounding correct), `onEnd` fires exactly once via `endedRef` guard (verified before-zero / at-zero
  / repeated-tick / skip / unmount), interval cleared on zero and on unmount, pause freezes / resume
  continues from frozen value off the run-level `paused` flag (verified with a probe driving the
  `paused` prop), auto-start via lazy `useState` init (no mount effect, no StrictMode double-fire
  hazard since the guard is idempotent). No defects.
- `src/lib/sound.ts` — WebAudio + vibration, both defensively guarded, no-throw without the APIs.
  No defects.
- `src/components/RunView.tsx` — persist-on-change + clear-on-finish + resume-on-mount wiring is
  correct and loop-free; out-of-range persisted index renders FinishedView safely; missing-ref step
  renders a placeholder; bad `:workoutId` → not-found (after seed loads); `expandWorkout` memoized on
  `[workout, blocks, exercises]`; StepCard remounted per step (`key={currentStepIndex}`) so the
  countdown resets cleanly; rest auto-advances via `onEnd → onSkip` exactly once (no double-advance).
  Two MEDIUM/LOW UX issues above (paused run can advance; Start/Skip toggle equality).
- `tests/domain/expand.test.ts` — strong: asserts **exact** `kinds()` arrays and exact counts,
  including a 12-step two-block fixture; rest level + `nextExerciseName` asserted. Gap: **no
  `sets = 0` case** (would have caught the HIGH bug); no orphan-rest / empty-block test.
- `tests/domain/run.test.ts` — asserts finish at exactly the last step and resume-at-k; de-dup
  asserted. Gap: `next`/`prev` never exercised against finished/paused state.
- `tests/lib/use-countdown.test.tsx` — proves onEnd-fires-once (call counter), no-fire-after-unmount
  (advances time post-unmount, asserts counter unchanged), pause/resume, skip. Honest, can fail.
- `tests/lib/sound.test.ts` — asserts no-throw without APIs and that the oscillator path runs with a
  faked `AudioContext`. Honest.
- `tests/components/run-view-smoke.test.tsx` — renders first step, advances on Done, finishes and
  clears persisted run, remount-resumes mid-workout, not-found path. Solid smoke coverage.

## Checks

- `npm run check`: **PASS** — tsc + Biome clean, 304/304 tests pass.
- `npm run build`: **PASS** — vite build succeeds.
