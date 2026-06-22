# Workout Planner

A fully static React + TypeScript web app for managing **exercises**, **blocks** and
**workouts**, and running guided workout sessions. Built to be hosted on GitHub Pages with no
backend — user data lives in the browser (localStorage + IndexedDB) and can be exported/imported
as JSON.

See [`devel/specs/workout-planner.md`](devel/specs/workout-planner.md) for the full
specification and [`devel/implementation_plans/workout-planner.md`](devel/implementation_plans/workout-planner.md)
for the milestone-by-milestone plan.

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

## Deployment

Pushing to `main` triggers the GitHub Actions workflow in
[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml), which builds the app and deploys
`dist/` to GitHub Pages. The app is served under `/workout-planner/` (see `base` in
[`vite.config.ts`](vite.config.ts)).
