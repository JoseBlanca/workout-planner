# workout-planner — Specification (draft)

> Status: **ready to implement** — all open questions resolved (see §10).
> Working directory: `~/devel/web_ejercicio`. GitHub repo / Pages name: `workout-planner`.

## 1. Goal

A small web app to:

1. Browse a catalog of **exercises** (each with instructional text and an image).
2. Group exercises into reusable **blocks**.
3. Prepare **workouts** (an ordered list of blocks, with rest periods).
4. **Run** a prepared workout: it shows the current exercise (image + text + reps/timer),
   lets you mark each one done, handles rest, and always tells you what comes next.

Hard constraint: the site must be **fully static** so it can be hosted on **GitHub Pages**.
Persisting user data on a single device is desirable; losing it on a browser change or
update is acceptable (but mitigated by JSON export/import).

## 2. Non-goals (for now)

- No backend, accounts, or sync between devices (export/import JSON covers manual transfer).
- App-created exercise images are paste-only (no file upload / URL / repo picker); seed images
  live in the repo.
- No analytics/progress charts over time (could come later).
- No editing of site-seeded blocks/workouts in place — edit a duplicate instead (see §6.1).

## 3. Tech stack

Mirrors the existing `abi_viewer` project conventions:

- **React 19 + Vite + TypeScript** (strict), **Biome** (lint/format), **Vitest** (tests).
- Production dependencies: **only `react` and `react-dom`**. No small/niche libraries — the
  few things a library would give us are reimplemented in-house:
  - **Hash router** (e.g. `#/exercises`, `#/exercises/:id`, `#/blocks`, `#/workouts`,
    `#/run/:workoutId`, `#/settings`) — works on GitHub Pages with no server config.
  - **Persistence**: a small typed module over `localStorage` (versioned schema) for the JSON
    entities, plus **IndexedDB** for pasted image blobs (both browser built-ins).
  - **Timers** (duration & rest): hand-rolled from timestamps.
  - **Markdown**: a minimal, safe in-house renderer (bold, italics, lists, links, line
    breaks) — see [Q1a]. Author-controlled content, but still HTML-escaped to be safe.
- All code, identifiers, and UI copy in **English**.
- Responsive / mobile-first: the run view must be comfortable on a phone during a workout.

## 4. Vocabulary

Standard "gym" English, kept as conventional as possible:

- **Exercise** — the basic unit (e.g. push-up, plank). Shipped in the repo or created in the
  app, and **immutable**: editing one produces a *new* exercise (its content hash changes), so
  blocks that referenced the original keep working unchanged.
- **rep** (repetition) — one repetition of a movement.
- **set** — one bout of an exercise: a number of reps, or a duration. "3 sets of 12 reps"
  = perform 12 reps, rest, repeat, three times.
- **metric** — how a set is measured: by **reps** (count) or by **time** (seconds). A given
  exercise has a *natural* metric kind (a plank is time, a push-up is reps).
- **Block** — an ordered, reusable list of one or more exercises, each configured with
  sets / reps-or-time / rest. (A "single loose exercise" is just a one-exercise block.)
- **Workout** — an ordered list of blocks plus rest times; the full prepared session.
- **Workout run** — a live execution of a workout.

Hierarchy: **Exercise → Block → Workout**.

### Defaults & overrides

An exercise carries **default** values (its natural metric kind + a default value, e.g. a
plank defaults to 30s). Those are only a template to prefill the form. The real values
(sets, reps/time, rest) are set on the **block item** when the exercise is added to a block,
and can override the defaults.

## 5. Domain model

```ts
// --- Exercise: shipped in the repo or created in the app; immutable (see §6, §7) ---
type MetricKind = "reps" | "time";

// A concrete prescription for one set: how many reps, or how many seconds.
type SetMetric =
  | { kind: "reps"; reps: number }
  | { kind: "time"; seconds: number };

// Every entity also carries a derived `contentHash` (canonical content -> hash) used for
// content-based identity & dedup on seeding/import. See §6.1.

// Only `name` is required to create an exercise; everything else is optional. Users of this
// kind of app already recognize exercises by name, so text/image/metric can be left empty.
type ExerciseImage =
  | { kind: "repo"; path: string }      // seed exercises: a file in public/exercises/images/
  | { kind: "pasted"; dataUrl: string }; // app exercises: an image pasted from the clipboard

interface Exercise {
  id: string;              // seed = author slug ("push-up"); device = generated id
  name: string;            // required
  text?: string;           // optional instructions, markdown
  image?: ExerciseImage;   // optional; seed = repo path, app = pasted (see §6.1 storage)
  metricKind?: MetricKind; // optional natural metric ("reps" | "time")
  defaultMetric?: SetMetric;    // optional template value to prefill block forms
  defaultSets?: number;         // optional template number of sets
  defaultRestSeconds?: number;  // optional template rest between sets
  tags?: string[];              // optional, for filtering
  source: "seed" | "device";    // seed = shipped in repo; device = created in app
  contentHash: string;          // derived: hash of all content fields — see §6.1
}

// --- Block: created in the app, stored in the browser ---
// A block item = an exercise plus how to perform it here. A block has >= 1 item.
interface BlockItem {
  exerciseId: string;
  sets: number;                 // number of sets
  metric: SetMetric;            // reps or time per set (may differ from default)
  restSecondsBetweenSets: number;
}
interface Block {
  id: string;
  name: string;
  items: BlockItem[];           // at least one
  source: "seed" | "device";    // seed = shipped read-only template; device = user's
  contentHash: string;          // derived: hash(name + item contents) — see §6.1
}

// --- Workout: created in the app, stored in the browser ---
interface Workout {
  id: string;
  name: string;
  blockRefs: string[];          // ordered block ids [Q4: reference vs. snapshot]
  restSecondsBetweenExercises: number;  // rest inserted between exercises within the workout
  restSecondsBetweenBlocks: number;     // rest inserted between blocks
  createdAt: string;            // ISO timestamp
  source: "seed" | "device";    // seed = shipped read-only template; device = user's
  contentHash: string;          // derived: hash(name + block hashes + rests) — see §6.1
}

// --- Workout run: live execution state, stored so a reload resumes ---
interface WorkoutRun {
  id: string;
  workoutId: string;
  startedAt: string;
  currentStepIndex: number;
  completedStepIndices: number[];
  status: "running" | "paused" | "finished";
}
```

The run is driven by a pure function that **expands** a `Workout` (with its blocks and their
items) into a flat list of **steps** — set step, rest-between-sets, next set, rest-between-
exercises, ..., rest-between-blocks — at three rest levels. The run state machine then just
advances an index over that step list, which makes it easy to unit-test.

## 5.1. Run / advance behavior

How the run advances depends on the current step (this is the core UX):

- **Reps set** — the screen shows the exercise (image + text) and the target reps. The user
  taps a **Done** button to complete the set and move on.
- **Time set** — the screen shows the exercise and a **Start** button. Tapping Start runs an
  on-screen **countdown**, large and clearly visible (no external timer app needed). When it
  reaches zero a **sound** plays to signal time is up.
- **Rest step** — a countdown for the configured rest time. It **auto-starts** and
  **auto-advances** when it ends (with a sound), with a **Skip** button to end it early.

Sounds: a short cue when any countdown (time set or rest) reaches zero. Vibration on mobile is
a nice-to-have we can add if the browser supports it.

## 6. Where data lives

Each entity can come from up to three sources, merged into one catalog (see §6.1):

| Concept     | Site seed (repo)        | Device (localStorage) | Import (JSON) |
|-------------|-------------------------|-----------------------|---------------|
| Exercise    | `public/exercises/exercises.json` + images | user-created, immutable (meta in localStorage, pasted image in IndexedDB) | yes |
| Block       | `public/blocks.json` (read-only templates) | user-created/edited   | yes |
| Workout     | `public/workouts.json` (read-only templates) | user-created/edited | yes |
| Workout run | —                       | live state (resume on reload) | — |

- **Adding/editing exercises** = editing `exercises.json` and dropping an image in the repo,
  then committing. (Acceptable per the "images in the repo for now" decision.)
- **Predefined blocks/workouts** ship in the repo as read-only **templates**. The user can run
  them or **duplicate** them into their device store to edit a copy.
- **Export/Import JSON**: export downloads the user's device exercises (with pasted images
  embedded as base64), blocks, and workouts. Import merges them back with dedup (§6.1). This is
  the backup / transfer path.

## 6.1. Identity, seeding & merge

The app builds its working catalog by merging the three sources above. To avoid duplicates we
use **content-based identity**.

- Every exercise / block / workout has a stable `id` (seed = author slug; device = generated
  id) **and** a derived `contentHash` computed from its canonical content.
- The hash is **recursive through references**: a block's hash includes its name and each
  item's (exercise `contentHash` + sets + metric + rest); a workout's hash includes its name,
  its blocks' `contentHash`es in order, and the rest times.
- **Hash function**: a small in-house non-cryptographic hash (**cyrb53**, ~10 lines) over the
  canonical JSON of all content fields — synchronous, dependency-free. Dedup, not security, so
  this is sufficient. An exercise's hash covers name, text, metric defaults, tags, and the
  image reference: the repo `path` for seed images, or the pasted `dataUrl` (the base64 bytes,
  already in hand) for app images — so two identical pasted images dedup correctly.

**Image storage**: pasted images can be large, so their bytes live in **IndexedDB** (built-in,
no dependency), keyed by exercise id; the lightweight JSON entities stay in `localStorage`. The
app rehydrates `image.dataUrl` from IndexedDB when loading an exercise. Seed images are just
files served from `public/`.

**Merge rule** (applied when seeding from the repo and when importing a file): for each
incoming entity, if one with the same `contentHash` already exists (in seed or device), skip
it and remap any references from the incoming id to the existing id. Net effect: "no need to
add an exercise/block/workout already present on the site or on the device."

**Editing**:
- **Exercises are immutable** (whatever the source): "editing" an exercise always produces a
  *new* device exercise with a new id/hash; the original stays. Blocks keep referencing the
  original until the user repoints them. (Identical edits dedup via the merge rule.)
- **Blocks & workouts are mutable** when `source: "device"`: editing changes them in place,
  and because workouts reference blocks by id, editing a block updates every workout using it.
- `source: "seed"` blocks/workouts are read-only; editing one first creates a `source: "device"`
  duplicate, then edits the copy.

**Export** writes only `source: "device"` entities (the user's own), each with its
`contentHash`, so importing elsewhere dedups correctly.

## 7. Views

The three entity types (exercise, block, workout) share a common **catalog + detail/editor**
pattern; the run and settings views are special. Top nav: Exercises · Blocks · Workouts ·
Settings.

### 7.1. Catalog pattern (Exercises, Blocks, Workouts)

A searchable list of the entity, merging seed + device items (§6.1). Common to all three:

- **Search/filter** by name (and for exercises, by `tags` and a snippet of the text).
- **Add new** → opens the detail/editor in "create" mode.
- **Open** an item → its detail/editor view.
- **Remove** a *device* item (with confirmation). Seed items can't be removed from the app
  (remove them from the repo); a "hide" toggle could come later.
- Each row shows whether it's a **seed** template or the user's own, and (for blocks/workouts)
  a quick **Duplicate** action; workouts also show **Start run**.

Removal safety: removing an entity still referenced elsewhere (an exercise used by a block, a
block used by a workout) warns and lists what would be affected; the reference becomes a
clearly-marked "missing" placeholder rather than silently breaking the run.

### 7.2. Exercise detail / editor

- **View** a single exercise: full image, rendered markdown text, natural metric, defaults
  (sets / reps-or-time / rest), and tags.
- **Edit / New**: a form where **only the name is required**; optional markdown text (with live
  preview), an optional **pasted image** (paste from clipboard; clearable), metric kind, default
  metric value, default sets, default rest, tags.
- Because exercises are **immutable**, **Save** always creates a *new* device exercise (an
  identical one dedups away). The UI should make this clear — e.g. the button reads
  "Save as new exercise". Editing a seed exercise simply prefills the form from it.

### 7.3. Block detail / editor

- **View** a block: its ordered items, each showing the exercise, sets, reps-or-time, and
  rest between sets.
- **Edit / New**: name the block; add exercises (from the catalog), reorder them, and set
  sets / reps-or-time / rest per item (prefilled from the exercise defaults, overridable).
  At least one item required.
- Device blocks edit in place; opening a seed block offers **Duplicate to edit**.

### 7.4. Workout detail / editor

- **View** a workout: its ordered blocks (each expandable to its exercises) and the rest
  times (between exercises, between blocks). A **Start run** button.
- **Edit / New**: name the workout; add blocks (from the catalog), reorder them, set the two
  rest times.
- Device workouts edit in place; opening a seed workout offers **Duplicate to edit**.

### 7.5. Run

The core utility once exercises, blocks and workouts exist. Launched from a workout.

- Shows the **current step** large: for an exercise set, the image + markdown text + target
  reps or a big countdown; for a rest step, the rest countdown.
- **Controls**: Start (time sets), Done (reps sets), **Pause/Resume**, **Skip** (rest or
  current set), **Previous / Next** to move between steps manually, and **Finish/Abort**.
- A **progress** indicator (e.g. step X of N, or a bar) and a **peek at the next** exercise.
- Sound cue when a countdown ends (§5.1).
- Run state persists, so reloading mid-workout **resumes** where you left off.

### 7.6. Settings

- **Export** device data (exercises + blocks + workouts) to a JSON file; **Import** merges a
  file back with dedup (§6.1).
- **Clear device data** (with confirmation).
- App version / build info.

## 8. Project structure (proposed)

```
src/
  main.tsx
  style.css
  domain/      # pure types & logic: exercise, block, workout, run state machine, step expansion, content hash, merge
  lib/         # hash router, localStorage store, json export/import, timer hook, markdown, sound
  data/        # loads the seed catalog (exercises/blocks/workouts) from public/
  components/  # App shell + catalog/editor views (exercise, block, workout) + run + settings + widgets
public/
  exercises/
    exercises.json
    images/
  blocks.json      # predefined block templates (read-only)
  workouts.json    # predefined workout templates (read-only)
tests/         # vitest on domain/ and lib/
.github/workflows/deploy.yml   # build + deploy to GitHub Pages
vite.config.ts   # base: "/workout-planner/"
```

## 9. Deployment

- `vite.config.ts` `base` set to `/workout-planner/`.
- GitHub Actions workflow: `npm ci && npm run build`, then deploy `dist/` via the official
  Pages actions. No extra npm dependency.

## 10. Open questions

Resolved:

- **Hierarchy** — Exercise → Block → Workout; a workout holds blocks only; a block has >= 1
  exercise. ✓
- **Sets** — a block item carries an explicit `sets` count (3×12), not duplicated entries. ✓
- **Defaults** — exercises carry default metric/sets/rest; block items override them. ✓
- **[Q1] Text** — markdown, rendered by a minimal in-house renderer. ✓
- **Advance** — reps: tap Done; time: tap Start → on-screen countdown → sound at zero. ✓
- **[Q6] Sound** — yes, a cue when a countdown ends; vibration optional. ✓
- **Seeding & merge** — blocks/workouts can be shipped in the repo (read-only templates) as
  well as user-created; merged with content-hash dedup; seeds edited via duplicate. ✓
- **[Q1a] Markdown subset** — bold, italics, bullet/numbered lists, links, inline code, line
  breaks. (No headings/images for now.) ✓
- **[Q2] Tags** — yes; exercises carry optional `tags`, catalog has a tag filter. ✓
- **[Q4] Block reference** — a workout **references** blocks by id; editing a block updates
  every workout that uses it. ✓
- **[Q5] Rest** — auto-start + auto-advance with a Skip button; no dedicated warm-up/cool-down
  (use a block for that). ✓
- **[Q9] Exercise hash** — `text + image ref`; image bytes deferred as a future improvement. ✓
- **[Q7] History** — **deferred**; runs are discarded once finished (add later if missed).
- **[Q8] Name** — `workout-planner`. ✓
- **Exercises in-app** — exercises can be created/edited in the app and are **immutable**
  (edit = new exercise); they are exported/imported like blocks/workouts. ✓
- **[Q10] Exercise image** — **paste from clipboard only**, optional; only `name` is required.
  Pasted bytes stored in IndexedDB; embedded as base64 in exports. ✓

All open questions resolved — spec ready to implement.

## 11. Milestones (tentative)

1. Scaffold project (Vite + React + TS + Biome + Vitest), config, deploy workflow.
2. Domain model + storage module + tests.
3. Catalog view + sample exercises with images.
4. Blocks view.
5. Workouts view.
6. Run view (the core experience).
7. Export/Import + Settings.
8. Polish (responsive, sound cues).
