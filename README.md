# Workout Planner

A fully static React + TypeScript web app for managing **exercises**, **blocks** and
**workouts**, and running guided workout sessions. Built to be hosted on GitHub Pages with no
backend — user data lives in the browser (localStorage + IndexedDB) and can be exported/imported
as JSON.

See [`devel/specs/workout-planner.md`](devel/specs/workout-planner.md) for the full
specification and [`devel/implementation_plans/workout-planner.md`](devel/implementation_plans/workout-planner.md)
for the milestone-by-milestone plan.

## What it does

- **Exercises** — browse a catalog (with instructional markdown + an image), search by
  name/tag/text, and create your own. Exercises are *immutable*: editing one saves a new
  exercise, so blocks that referenced the original keep working.
- **Blocks** — group exercises into a reusable block, each item configured with sets,
  reps-or-time, and rest between sets (prefilled from the exercise's defaults, overridable).
- **Workouts** — assemble an ordered list of blocks plus rest between exercises and between
  blocks. Workouts reference blocks by id, so editing a block updates every workout that uses it.
- **Run** — execute a workout step by step: it shows the current exercise (image + text + target
  reps, or a large countdown for timed sets), auto-handles rest with a sound cue at zero, and
  always previews what's next. The run is persisted, so reloading mid-workout resumes. On a phone
  it keeps the screen awake (Wake Lock API, where supported) and can vibrate at each cue.
- **Settings** — export your device data to JSON, import it back (deduplicated), or clear it.

Seed **exercises**, **blocks** and **workouts** ship in the repo as read-only templates; the app
merges them with your device data. The whole UI is responsive/mobile-first and keyboard-operable.

## Tech stack

- **React 19 + Vite + TypeScript** (strict)
- **Biome** for lint/format, **Vitest** for tests
- Runtime dependencies are limited to `react` / `react-dom`; everything else (hash router,
  storage, markdown, content hash, timers, sound) is hand-rolled.

## Development

```sh
npm install      # install dependencies
npm run dev      # start the dev server
npm run check    # tsc --noEmit + biome check + vitest run (the gate)
npm run build    # type-check then build to dist/
npm run preview  # preview the production build
```

### Useful scripts

| Script              | What it does                                  |
| ------------------- | --------------------------------------------- |
| `npm test`          | Run the test suite once                       |
| `npm run test:watch`| Run tests in watch mode                       |
| `npm run coverage`  | Run tests with coverage                       |
| `npm run lint`      | Biome lint/format check                       |
| `npm run lint:fix`  | Biome lint/format check with autofix          |
| `npm run format`    | Format files in place                         |

## Data model

Three entity types, in a hierarchy of **Exercise → Block → Workout** (see `src/domain/types.ts`):

- **Exercise** — a movement: `name` (required), optional markdown `text`, image, natural metric
  (`reps` | `time`), and default sets/metric/rest used to prefill block forms. `source` is `seed`
  (shipped in the repo) or `device` (created in the app); exercises are immutable.
- **Block** — `name` + an ordered list of items; each item is an `exerciseId` plus its `sets`,
  `metric` (reps or seconds), and `restSecondsBetweenSets`.
- **Workout** — `name` + ordered `blockRefs` (block ids) plus `restSecondsBetweenExercises` and
  `restSecondsBetweenBlocks`.
- **WorkoutRun** — live run state (current step, completed steps, status) persisted so a reload
  resumes.

Every entity carries a derived **`contentHash`** (a small in-house `cyrb53` hash over its
canonical content, recursive through references). Identity is content-based: when the seed,
device and imported catalogs are merged, entities with the same hash are deduplicated and
references are remapped. Pasted images live in IndexedDB (keyed by exercise id); the lightweight
JSON entities live in localStorage (versioned). Seed catalogs are served from `public/`
(`exercises/exercises.json` + images, `blocks.json`, `workouts.json`).

The codebase keeps pure logic in `src/domain/` (types, content hash, merge/dedup, step expansion,
run state machine) and `src/lib/` (hash router, storage, markdown, timers, sound, wake lock,
export/import); React components in `src/components/` stay thin. Tests mirror the source tree
under `tests/`.

## Deployment

Pushing to `main` triggers the GitHub Actions workflow in
[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml), which runs the quality gate
(`npm run check`), builds the app, and deploys `dist/` to GitHub Pages. The app is served under
`/workout-planner/` (see `base` in [`vite.config.ts`](vite.config.ts)).
