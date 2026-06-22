# workout-planner — Implementation Plan

> Companion to the spec: `~/devel/specs/exercise-trainer.md` (the spec file name predates the
> `workout-planner` rename). Project repo: `~/devel/web_ejercicio` (to become `workout-planner`).
> Method: **red/green/refactor TDD** for all pure logic, per `ia/skills/implement-typescript.md`.

## Guiding principles

- **Pure-first.** Push logic into `domain/` and `lib/` pure functions; keep components thin.
  Pure code is TDD'd before any UI consumes it.
- **Each milestone is shippable & verifiable.** It ends green on `npm run check` and, where it
  has UI, is manually checkable in `npm run dev`.
- **No new dependencies** beyond `react` / `react-dom` (+ dev tooling). Small utilities are
  hand-rolled (router, storage, markdown, hash, timer, sound).
- **Review gate.** After each milestone with non-trivial logic, optionally run
  `ia/skills/code-review.md` → `ia/skills/fix-code-review.md` before moving on.

## Dependency order (why this sequence)

Domain types and content-hash underpin everything → persistence/merge need the types →
the entity views need persistence → the run needs blocks/workouts to exist → settings and
polish come last. The run view (the core utility) is reachable only once exercises, blocks and
workouts can be created, so it is milestone 6.

---

## M0 — Scaffold, tooling & deployment ✅ DONE

**Goal:** a strict, tested, deployable empty app.

> **Status: complete** (branch `m0-scaffold`, merged to `main`). `npm run check` green;
> `npm run build` emits `dist/` with `/workout-planner/` base; CI deploy workflow committed
> (runs the quality gate before build). Review: 0 critical / 0 high; 2 medium (CI gate +
> concurrency) fixed; 3 low deferred (Node `engines` field, `#app` missing no-op, smoke test
> asserts on config strings only).

Steps:
1. Scaffold Vite + React 19 + TS (`react-ts` template) in the repo; remove boilerplate.
2. `tsconfig.json` strict (mirror `abi_viewer`: `strict`, `noUncheckedIndexedAccess`,
   `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, etc.).
3. Biome config (mirror `abi_viewer`: `noExplicitAny: error`, complexity warn, 2-space/100-col).
4. Vitest config (node env default; `jsdom` per-file when needed); add `@` → `src` alias.
5. `vite.config.ts` with `base: "/workout-planner/"`.
6. `package.json` scripts: `dev`, `build` (`tsc --noEmit && vite build`), `test`, `test:watch`,
   `coverage`, `lint`, `format`, `check`.
7. `.gitignore` (node_modules, dist, *.local, .DS_Store).
8. `.github/workflows/deploy.yml`: on push to default branch → `npm ci && npm run build` →
   upload `dist/` → deploy via official Pages actions.
9. Move `ia/skills/` into place (already present); add a short `README.md`.
10. One smoke test (`tests/smoke.test.ts`) so `npm test` passes.

**Deliverable / acceptance:** `npm run check` green; `npm run dev` serves a placeholder;
`npm run build` emits `dist/`; CI workflow committed.

---

## M1 — Domain core: types, content hash, merge/dedup (pure, TDD) ✅ DONE

**Goal:** the data model and identity rules as pure, fully-tested functions.

> **Status: complete** (branch `m1-domain-core`, merged to `main`). 58 tests green.
> Shipped `domain/types.ts` (branded `ContentHash`, `assertNever`), `lib/hash.ts`
> (`cyrb53`, deterministic `canonicalize`, `toContentHash`), `domain/content-hash.ts`
> (recursive exercise/block/workout hashes; missing refs → deterministic sentinel),
> `domain/merge.ts` (bottom-up dedup with consistent reference remapping; re-import
> is a no-op; unresolved refs reported). Review: 1 critical fixed (id-collision in
> dedup corrupted child-hash lookups → data loss; now unique-id-on-add + hash
> normalization, re-reviewed clean) + a related medium. Deferred (efficiency/style):
> `mergeCatalog` does a final redundant re-merge to gather unresolved refs;
> `MISSING_REF` cast accepted.

Steps (each red→green→refactor):
1. `domain/types.ts` — `MetricKind`, `SetMetric`, `ExerciseImage`, `Exercise`, `BlockItem`,
   `Block`, `Workout`, `WorkoutRun`, plus branded `ContentHash`.
2. `lib/hash.ts` — `cyrb53` over a string; helper `canonicalize(value)` producing deterministic
   JSON (sorted keys, explicit handling of `undefined` vs missing).
   - Tests: stable across key order; different content → different hash; same content → same hash.
3. `domain/content-hash.ts` — `exerciseHash`, `blockHash`, `workoutHash` (recursive through
   child hashes per spec §6.1).
   - Tests: identical entities match; any defining-field change differs; pasted-image `dataUrl`
     included; block/workout hash changes when a child changes.
4. `domain/merge.ts` — `mergeCatalog(sources)` / `mergeImport(existing, incoming)`: dedup by
   `contentHash`, remap incoming references (block→exercise, workout→block) to existing ids.
   - Tests: re-import is a no-op; importing site-shipped item dedups; reference remapping;
     unresolved reference produces a clearly-marked "missing" marker, not a crash.

**Deliverable / acceptance:** `domain/` + `lib/hash.ts` covered by unit tests; `npm run check`
green. No UI yet.

---

## M2 — Persistence & app infrastructure ✅ DONE

**Goal:** storage, routing, and the app shell the views plug into.

> **Status: complete** (branch `m2-persistence-shell`, merged to `main`). 90 tests green;
> `npm run build` green. Shipped `lib/store.ts` (versioned localStorage, never-throw load
> with recovery, discriminated save, migrate seam; Storage injected), `lib/image-store.ts`
> (IndexedDB blob store, IDBFactory injected; tested with a hand-rolled in-memory fake — no
> new runtime deps), `lib/router.ts` (pure parseRoute/formatRoute + useRoute), `lib/use-store.ts`
> (useSyncExternalStore, stable snapshot, cross-tab sync), `components/App.tsx` (nav + route
> switch over empty placeholder views). `jsdom` added as a dev dependency. Review: 1 critical
> fixed (parseRoute URIError on malformed percent-escape → app blank). Deferred: load() tolerates
> malformed currentRun without a recovered signal (revisit in M6); migrate re-validates against
> current shape only (revisit at first real migration); a test hardcodes the store key.

Steps:
1. `lib/store.ts` — typed `localStorage` layer with a **versioned schema** + migration hook;
   load/save device exercises (meta), blocks, workouts, current run. Guard JSON parse and
   quota errors (return discriminated results, never throw on bad reads).
   - Tests (jsdom or a fake storage): round-trip; corrupt data → safe default; version bump path.
2. `lib/image-store.ts` — IndexedDB wrapper for pasted image blobs keyed by exercise id
   (put/get/delete). Thin async API.
   - Tests with a fake/in-memory IndexedDB (or `jsdom` + fake-indexeddb-style shim written by hand).
3. `lib/router.ts` + `useRoute` — hash router (`#/exercises`, `#/exercises/:id`, `#/blocks`,
   `#/blocks/:id`, `#/workouts`, `#/workouts/:id`, `#/run/:workoutId`, `#/settings`).
   - Tests: parse/format routes; param extraction; unknown route → default.
4. `lib/use-store.ts` — `useSyncExternalStore` subscription so views react to store changes.
5. `components/App.tsx` + top nav (Exercises · Blocks · Workouts · Settings); route switch.

**Deliverable / acceptance:** navigating between empty views works; data persists across reload;
`npm run check` green.

---

## M3 — Exercises (catalog + detail/editor) ✅ DONE

**Goal:** browse, create, view and (immutably) edit exercises; load the seed catalog.

> **Status: complete** (branch `m3-exercises`, merged to `main`). 156 tests green; build green
> (seed JSON + SVGs emit to `dist/`). Shipped `lib/markdown.ts` (safe renderer, escape-first +
> href scheme allowlist — independently fuzzed, no XSS bypass), `data/seed.ts` (parse/normalize
> hashes, BASE_URL fetch, never throws) + 4 seed exercises with SVG images + empty block/workout
> stubs, `components/exercise-filter.ts`, `exercise-editor-helpers.ts` (buildExercise,
> resolveSaveTarget), `use-exercises.ts`, `ExerciseCatalog.tsx`, `ExerciseEditor.tsx`; wired the
> exercise routes. Review: 0 critical, 1 high fixed (save-as-new of unchanged content navigated
> to a dead page; now resolves to the dedup twin). **Deferred follow-ups (pick up later):**
> (a) pasted image bytes are also stored in localStorage — move to IndexedDB-only with a
> rehydration pass (M7/M8); (b) remove lacks a block-reference guard — add in **M4** when blocks
> exist; (c) emphasis can splice tags inside a link URL (inert, link-breaking) — minor; (d)
> `useExercises` re-merges every render — memoize if it shows up (M8).

Steps:
1. `lib/markdown.ts` — minimal safe renderer (bold, italics, bullet/numbered lists, links,
   inline code, line breaks); HTML-escape everything.
   - Tests: each construct; escaping of `<`, `>`, `&`, quotes; malformed input doesn't throw.
2. `data/seed.ts` — load `public/exercises/exercises.json` (+ seed `blocks.json`, `workouts.json`
   stubs) and merge with device data (M1 merge). Author 3–5 sample exercises with images.
3. `components/ExerciseCatalog.tsx` — list (thumbnail + name), search by name/tag/text snippet,
   tag filter, add/open/remove (device only), seed vs device badge.
4. `components/ExerciseEditor.tsx` — form: name required; optional markdown text + live preview;
   optional **clipboard-paste image** (clearable) → IndexedDB; metric kind, default metric value,
   default sets, default rest, tags. **Save = create new device exercise** ("Save as new").
   - Tests (pure helpers): form→`Exercise` builder; "save creates new id/hash"; identical save
     dedups; paste handler rejects non-image content.

**Deliverable / acceptance:** can create an exercise (name only), paste an image, view rendered
markdown, edit-as-new; seed exercises appear; removal guards references. `npm run check` green.

---

## M4 — Blocks (catalog + detail/editor) ✅ DONE

**Goal:** compose reusable blocks from exercises.

> **Status: complete** (branch `m4-blocks`, merged to `main`). 207 tests green; build green
> (blocks.json emits/parses). Shipped `block-editor-helpers.ts` (buildBlock, defaultItemFor
> prefill, bounds-safe reorder, integer-strict validateBlock, resolveBlockSaveTarget),
> `block-filter.ts`, `block-references.ts`, `use-blocks.ts`, `BlockCatalog.tsx`, `BlockEditor.tsx`
> (per-item sets/metric/rest with prefill+override, reorder, missing-ref placeholder; device
> edit-in-place, seed Duplicate-to-edit), `data/seed.ts` block parsing + 2 seed blocks; wired
> the block routes; ExerciseCatalog removal now guards block references (M3 deferral closed).
> Review: 0 critical, 0 high; fixed 1 medium (non-integer sets/reps would break M6).
> **Deferred:** editing a device block to be byte-identical to a *different* device block can
> dedup it off a dead page (edge; needs a product decision); metric-kind change discards the
> entered value + magic numbers; useBlocks re-merges each render (M8).

Steps:
1. `components/BlockCatalog.tsx` — list/search; add/open/remove; seed badge + **Duplicate**.
2. `components/BlockEditor.tsx` — name; add exercises from catalog; reorder; per-item sets /
   reps-or-time / rest (prefilled from exercise defaults, overridable); ≥1 item required.
   Device blocks edit in place; seed blocks offer **Duplicate to edit**.
   - Tests (pure helpers): build/validate `Block` (≥1 item, valid metrics); reorder; default
     prefill + override; editing a device block recomputes its hash.

**Deliverable / acceptance:** create/edit blocks; defaults prefill and override; `npm run check` green.

---

## M5 — Workouts (catalog + detail/editor) ✅ DONE

**Goal:** assemble workouts from blocks with rest configuration.

> **Status: complete** (branch `m5-workouts`, merged to `main`). 258 tests green; build green
> (workouts.json emits/parses, refs resolve). Shipped `workout-editor-helpers.ts` (buildWorkout
> with id+createdAt injected, createdAt excluded from hash, recursive workoutHash → block edits
> propagate per §10[Q4]; bounds-safe reorderBlockRef; integer-strict validateWorkout;
> resolveWorkoutSaveTarget), `workout-filter.ts`, `use-workouts.ts`, `WorkoutCatalog.tsx`
> (+ Start run), `WorkoutEditor.tsx` (ordered blockRefs, two rest times, block→exercise
> expansion, missing-block placeholder; device edit-in-place, seed Duplicate-to-edit);
> `workoutsReferencing` guards block removal; seed workout added. Review: 0 critical, 0 high.
> **Deferred to M8 (consolidated):** the "Duplicate twice → dead page" + "edit to a different
> entity's exact content → dedup-off-dead-page" navigation edges span the exercise/block/workout
> catalogs — fix duplicate naming (e.g. "(copy 2)") and post-save nav uniformly. Also memoize
> the per-render `buildCatalog` in use-exercises/use-blocks/use-workouts.

Steps:
1. `components/WorkoutCatalog.tsx` — list/search; add/open/remove; seed badge + Duplicate;
   **Start run** on each workout.
2. `components/WorkoutEditor.tsx` — name; add/reorder blocks (by reference); set
   `restSecondsBetweenExercises` and `restSecondsBetweenBlocks`.
   - Tests (pure helpers): build/validate `Workout`; reference-by-id semantics (editing a block
     reflects in workouts that use it); hash recompute.

**Deliverable / acceptance:** create/edit workouts; block edits propagate (reference semantics);
`npm run check` green.

---

## M6 — Run (the core experience) ✅ DONE

**Goal:** execute a workout step by step. Pure run logic first, then the view.

> **Status: complete** (branch `m6-run`, merged to `main`). 309 tests green; build green.
> Shipped `domain/expand.ts` (expandWorkout → Step[]; one rest per transition at the highest
> boundary crossed; zero/no-leading/no-trailing rests; missing refs marked, no crash;
> zero-set items dropped), `domain/run.ts` (pure runReducer; completeSet/skip require running
> so pause holds; clamped next/prev; finish exactly at last step; resume round-trips),
> `lib/use-countdown.ts` (drift-free, onEnd once, cleanup), `lib/sound.ts` (guarded WebAudio +
> vibrate), `components/RunView.tsx` (persist+resume, big step, controls, peek). Review: 0
> critical, 1 high fixed (orphan rest for sets===0) + the paused-advance medium fixed.
> **Deferred:** next/prev lack a status guard (unreachable via UI); a domain-level schema
> validator for seed/imported entities would be a good addition (relevant to M7 import); 0s
> time set shows Start. Manual: audio, layout, phone viewport, live reload-resume.

Steps:
1. `domain/expand.ts` — `expandWorkout(workout, blocks, exercises) → Step[]`: interleave set
   steps and rest steps at three levels (between sets / exercises / blocks); discriminated
   `Step` union (`set` | `rest`), each carrying what the UI must show.
   - Tests: single set, multi-set with rest-between-sets, multi-exercise, multi-block; zero rest
     omitted; missing reference → marked-missing step (no crash); step counts exact.
2. `domain/run.ts` — pure run reducer / state machine over `Step[]` + `WorkoutRun`: actions
   `start`, `completeSet` (reps Done / time countdown end), `skip`, `next`, `prev`, `pause`,
   `resume`, `finish`. Advances index, tracks completed steps, computes `status`.
   - Tests: full happy path to `finished`; skip; prev/next bounds; pause/resume; resume from a
     persisted mid-run state lands on the right step.
3. `lib/use-countdown.ts` — timestamp-based countdown hook (start/pause/skip; fires onEnd).
   - Tests with `vi.useFakeTimers()`: counts down, fires once at zero, no drift, cleans up.
4. `lib/sound.ts` — short end-of-countdown cue (WebAudio beep; no asset dependency). Optional
   vibration via `navigator.vibrate` when present.
5. `components/RunView.tsx` — large current step (image + markdown + reps **Done**, or **Start**
   + big countdown; rest auto-starts/auto-advances with **Skip**); Pause/Resume, Prev/Next,
   Finish/Abort; progress (step X/N) + next-exercise peek; persist run for resume on reload.

**Deliverable / acceptance:** start a workout from its catalog, run it end to end on desktop and
phone viewport, reload mid-run and resume; sound fires at zero; `npm run check` green.

---

## M7 — Settings: export / import / clear ✅ DONE

**Goal:** backup and transfer device data.

> **Status: complete** (branch `m7-settings`, merged to `main`). 332 tests green; build green
> (version `__APP_VERSION__` in bundle). Shipped `lib/export-import.ts` (versioned device-only
> export; robust parseImport — guards JSON, validates envelope/version, drops malformed entries,
> enforces integer/positive sets/reps/seconds/rest, recomputes all hashes, no prototype
> pollution; applyImport wraps M1 mergeImport → re-import is a no-op + reference remap) and
> `components/Settings.tsx` (export download, import file-picker + IndexedDB image rehydrate,
> clear-with-confirm + currentRun reset, version/build info). Review: 0 critical, 1 high fixed
> (import bypassed the integer/positive invariant) + a stronger real-builder round-trip test.
> **Deferred (M8):** Settings clear/import/error paths lack component tests (manually verified);
> image rehydrate via fetch(dataUrl) could hit a strict CSP.

Steps:
1. `lib/export-import.ts` — serialize device exercises (with pasted images as base64), blocks,
   workouts to a JSON file; parse + validate + merge on import (reuse M1 merge for dedup).
   - Tests: export→import round-trip is a no-op (dedup); malformed file → specific error;
     partial/old-schema import handled; images survive the round-trip.
2. `components/Settings.tsx` — Export (download), Import (file picker), Clear device data
   (confirm), app version/build info.

**Deliverable / acceptance:** export a file, clear data, re-import and get the same catalog back;
`npm run check` green.

---

## M8 — Polish ✅ DONE

**Goal:** make it pleasant and robust on a phone during a workout.

> **Status: complete** (branch `m8-polish`, merged to `main`). 350 tests green; build green
> (`/workout-planner/` base + seed JSON/images emit). Part A: responsive/mobile-first (44px tap
> targets, large run countdown, reflowing controls, reduced-motion), a11y (route-synced title,
> nav aria-current, focus-visible, AA tokens, role=timer/progressbar/toolbar, labeled controls),
> a pleasant two-note chime over a shared AudioContext, a feature-detected Wake Lock hook (held
> while a run is live), shared EmptyState (loading/no-match/empty) across catalogs, README. Part
> B (deferred fixes closed): `duplicate-name.ts` uniqueCopyName resolves the cross-catalog
> duplicate dead-page class (verified by a real build+merge integration test); use-exercises/
> use-blocks/use-workouts memoize the merge (keyed on the stable store snapshot + seed; no
> staleness). Review: 0 critical, 0 high. **Remaining minor follow-ups (optional):** harden the
> duplicate handlers to read names at click time (latent, currently unreachable); reload-from-
> IndexedDB image rehydration on a fresh device; a domain-level entity validator; visual/phone
> audio/wake-lock need a hand check in `npm run dev`.

Steps:
1. Responsive / mobile-first pass (run view especially: large tap targets, readable countdown).
2. Accessibility: focus management, labels, keyboard for editors, color contrast.
3. Sound/vibration cue refinement; optional "keep screen awake" (Wake Lock API if available).
4. Empty/edge-state UX (no exercises yet, missing references shown clearly).
5. Final review pass (`code-review.md` → `fix-code-review.md`); update `README.md`.

**Deliverable / acceptance:** smooth on desktop + mobile viewport; deployed to GitHub Pages and
loads under `/workout-planner/`.

---

## Cross-cutting checklist (every milestone)

- [ ] New behavior covered by a test that was seen to fail, then pass (red→green).
- [ ] `npm run check` green (tsc + Biome + Vitest); no `any`, no unjustified `!`.
- [ ] Edge cases covered: empty / single / boundary / malformed / missing-reference.
- [ ] Pure logic lives in `domain/`/`lib/`; components stay thin.
- [ ] Manual checks (visual/layout, real clipboard paste, real audio) noted, not skipped silently.

## Milestone summary

| # | Milestone | Core output | Demoable? |
|---|-----------|-------------|-----------|
| M0 | Scaffold & deploy | Strict project + CI to Pages | placeholder |
| M1 | Domain core | types, content hash, merge/dedup | tests only |
| M2 | Persistence & shell | store, IndexedDB, router, nav | empty views |
| M3 | Exercises | catalog + editor + seed + markdown + paste | yes |
| M4 | Blocks | catalog + editor | yes |
| M5 | Workouts | catalog + editor | yes |
| M6 | Run | expand + state machine + run view + timer + sound | yes (core) |
| M7 | Settings | export / import / clear | yes |
| M8 | Polish | responsive, a11y, deploy | yes (shipped) |
