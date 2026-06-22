# Continuation prompt — workout-planner implementation

Paste the block below into a **new session** started in `~/devel/web_ejercicio`. A fresh
session picks up `.claude/settings.local.json` (bypassPermissions), so you won't be asked to
approve tool calls.

---

You are implementing **workout-planner**, a fully static React + TypeScript web app (GitHub
Pages) for managing exercises, blocks and workouts and running guided sessions. Working
directory: `~/devel/web_ejercicio`. Operate **autonomously** — `.claude/settings.local.json`
grants full permissions in this repo; do not ask for approval on individual tool calls.

Source of truth (read first):
- Spec: `devel/specs/workout-planner.md`
- Plan (milestones M0–M8): `devel/implementation_plans/workout-planner.md`
- Orchestrator process: `ia/skills/orchestrate-implementation.md` (your driver), with workers
  `ia/skills/implement-typescript.md`, `ia/skills/code-review.md`, `ia/skills/fix-code-review.md`.

**Run mode: AUTONOMOUS — auto-run all milestones M0→M8 without stopping at human gates.**
The user has explicitly authorized an autonomous multi-milestone run, including merging each
finished milestone branch into `main`. Do NOT pause for approval between milestones. Stop only
if: a spec decision is genuinely missing/ambiguous, `npm run check` can't be made green after
~2 maker attempts, or the review↔fix loop hits its 3-round cap — then escalate with a concise
summary and options.

Follow the orchestrator skill for each milestone: implement with TDD and commit; run an
**independent** code review (separate agent, given only the diff + acceptance criteria) and
commit its report; fix critical/high findings test-first and commit; verify with
`npm run check` yourself at every transition; update the plan and commit; then merge
`mx-<slug>` into `main` and proceed to the next milestone. Branch per milestone (`mx-<slug>`);
never build on `main` directly. Commit messages use the milestone prefix (e.g.
`M0: scaffold project`) and end with the co-author trailer:

    Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>

Constraints: no runtime deps beyond `react`/`react-dom` (+ dev tooling); all code/UI in
English; mirror abi_viewer conventions (React 19 + Vite + strict TS + Biome + Vitest;
`base: "/workout-planner/"`). Don't expand scope or invent spec decisions — pause and ask.

## Current state (where to resume)

**M0 (scaffold, tooling & deployment) is implemented but NOT yet committed**, on branch
`m0-scaffold`. Already done and verified:
- Scaffold at repo root: `package.json`, `tsconfig.json`, `biome.json` (migrated to schema
  2.5.0), `vite.config.ts` (`base: "/workout-planner/"`, `@`→`src`, Vitest node env),
  `index.html`, `src/main.tsx`, `src/components/App.tsx` (placeholder shell), `src/style.css`,
  `tests/smoke.test.ts`, `.github/workflows/deploy.yml` (Pages deploy on push to `main`),
  `README.md`. `.gitignore` updated to ignore `.claude/settings.local.json`.
- `npm install` done; `npm run check` is **green** (tsc + Biome + Vitest, 2 tests pass);
  `npm run build` emits `dist/` with the correct `/workout-planner/` base path.

**Next steps to finish M0:**
1. (Optional) Smoke-check `npm run dev` serves the placeholder.
2. Commit the scaffold: `M0: scaffold project (Vite + React 19 + TS + Biome + Vitest)` — note
   `node_modules/` and `dist/` are gitignored; `.claude/settings.local.json` must stay
   untracked.
3. Independent code review of the M0 diff → write `reports/code-review-<date>-m0.md`; commit
   `M0: code review report`. (M0 is config-only, so findings should be minor.)
4. Fix any critical/high findings test-first; commit `M0: address review findings`.
5. Mark M0 done in `devel/implementation_plans/workout-planner.md`; commit
   `M0: mark milestone complete`.
6. Merge `m0-scaffold` into `main` (no gate — autonomous run), then proceed to
   **M1 — Domain core (types, content hash, merge/dedup; pure, TDD)** and continue M1→M8 in
   order, committing at each step, merging each milestone branch into `main` when green.
