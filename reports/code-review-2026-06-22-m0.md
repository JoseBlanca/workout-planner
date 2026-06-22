# Code Review Report — 2026-06-22 (Milestone M0)

## Summary

Reviewed the single M0 commit (`43a6639`) — a config-only scaffold (Vite + React 19 + TS
strict + Biome + Vitest + GitHub Pages deploy). All acceptance criteria verified locally:
`npm run check` passes (tsc + Biome + Vitest), `npm run build` emits `dist/` and the built
`dist/index.html` references the `/workout-planner/` base path. There are **zero critical and
zero high** findings. Findings: 0 critical, 0 high, 2 medium, 3 low.

## Findings

### [MEDIUM] CI deploys without running the quality gate

**File:** `.github/workflows/deploy.yml:34-35`
**Description:** The `build` job runs only `npm run build` (`tsc --noEmit && vite build`). It never
runs `npm run check`, so Biome lint and the Vitest suite are not executed in CI. A failing test, a
lint error (e.g. `noExplicitAny`), or a `noUnusedLocals` issue that does not break `tsc --noEmit`
will still deploy.
**Impact:** The "gate" the project relies on (`npm run check`) is enforced only on developer
machines, not on the path to production. Broken-but-buildable code reaches GitHub Pages.
**Suggested fix:** Add a step running `npm run check` (or at least `npm run lint && npm test`)
before the build step, or a separate `ci`/`check` job that `build` depends on.

### [MEDIUM] Deploy concurrency cancels in-progress deployments

**File:** `.github/workflows/deploy.yml:14-16`
**Description:** `concurrency: { group: pages, cancel-in-progress: true }`. With a single group
covering both the build and the deploy, a newer push can cancel a deployment that is already
mid-flight. GitHub's own Pages starter workflow uses `cancel-in-progress: false` precisely so a
running deployment is allowed to finish.
**Impact:** Rapid successive pushes to `main` can interrupt an active Pages deployment, which can
leave the site in an indeterminate state until the next successful run.
**Suggested fix:** Set `cancel-in-progress: false` for the deploy concurrency group (cancelling
queued *builds* is fine; cancelling an in-flight *deploy* is not).

### [LOW] CI Node version is pinned below the toolchain's tested versions

**File:** `.github/workflows/deploy.yml:28`
**Description:** The workflow pins `node-version: 22` while `devDependencies` declare
`@types/node: ^25.6.0` and the repo is developed on Node 26 (verified locally). There is no
`engines` field in `package.json` to assert a minimum. Node 22 does satisfy Vite 8's minimum
(20.19+/22.12+), so the build works, but CI and dev environments diverge.
**Impact:** Behaviour differences between Node 22 (CI) and Node 26 (dev) could surface only at
deploy time. Low likelihood for a config-only milestone.
**Suggested fix:** Pin CI to the major used in development (e.g. `node-version: 24` or `26`) and/or
add an `engines.node` field so the version contract is explicit.

### [LOW] `main.tsx` silently no-ops when the mount node is absent

**File:** `src/main.tsx:6-13`
**Description:** `getElementById("app")` is correctly guarded with `if (root)`, but the `else`
branch does nothing — if the `#app` element is ever missing (e.g. an `index.html` typo), the app
renders nothing with no diagnostic.
**Impact:** A future edit to `index.html` that breaks the mount id would fail silently rather than
loudly. Trivial today since `index.html` ships the matching `id="app"`.
**Suggested fix:** Throw or `console.error` in the missing-root case so the failure is observable.

### [LOW] Smoke test only validates config strings, not a running app

**File:** `tests/smoke.test.ts:7-19`
**Description:** Both tests read `package.json` / `vite.config.ts` as text and assert on their
contents. They are genuine (they can fail — confirmed by reasoning about the assertions) but they
exercise no application code; `App`/`main` are never imported or rendered. The Vitest env is
`node`, so a DOM-rendering smoke test was likely deliberately deferred.
**Impact:** None functionally for M0; noted so later milestones add an actual render/behaviour
smoke test rather than treating config-string checks as coverage.
**Suggested fix:** When DOM-bearing code lands, add a jsdom render test for `App` (or a separate
Vitest project with `environment: "jsdom"`).

## Files reviewed

- `package.json` — scripts (dev/build/test/test:watch/coverage/lint/format/check) all present and
  correct; `build` = `tsc --noEmit && vite build`; deps limited to react/react-dom. No `engines`.
- `tsconfig.json` — all required strict flags present: `strict`, `noUncheckedIndexedAccess`,
  `exactOptionalPropertyTypes`, `verbatimModuleSyntax`. Also `isolatedModules`, `noEmit`.
- `biome.json` — `noExplicitAny: error`, complexity `warn`, 2-space indent, lineWidth 100. Matches
  requirements.
- `vite.config.ts` — `base: "/workout-planner/"`, `@`→`src` alias, Vitest `environment: "node"`,
  include patterns correct.
- `index.html` / `src/main.tsx` — mount id `app` is consistent between both. StrictMode used.
- `src/components/App.tsx`, `src/style.css` — placeholder shell, no logic. Clean.
- `tests/smoke.test.ts` — two file-content assertions; meaningful (can fail) but no app code.
- `.github/workflows/deploy.yml` — official Pages actions, correct permissions
  (contents:read/pages:write/id-token:write), build→deploy split. See MEDIUM/LOW findings.
- `README.md` — links to `devel/specs/...` and `devel/implementation_plans/...` both resolve.
- `.gitignore` — covers node_modules, dist, logs, editor, local Claude settings.

## Checks

- `npm run check`: **PASS** (tsc --noEmit + biome check [9 files, no fixes] + vitest [2 tests
  passed]).
- `npm run build`: **PASS** — emitted `dist/index.html` + `dist/assets/*`; built `index.html`
  references `/workout-planner/assets/...` (correct base path). `dist/` removed after verification
  (it is gitignored).
