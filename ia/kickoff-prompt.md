# Kickoff prompt — workout-planner implementation

Paste the block below into a fresh conversation (working directory
`~/devel/web_ejercicio`) to start building.

---

You are implementing **workout-planner**, a fully static React + TypeScript web app
(hosted on GitHub Pages) for managing exercises, blocks and workouts and running guided
workout sessions. Working directory: `~/devel/web_ejercicio`.

Read these first, they are the source of truth:

- **Spec** (frozen, "ready to implement"): `devel/specs/workout-planner.md` — goal,
  vocabulary (Exercise → Block → Workout, sets/reps/metric), domain model, run behavior,
  where data lives, content-hash dedup/merge, views, deployment.
- **Implementation plan**: `devel/implementation_plans/workout-planner.md` — milestones
  M0–M8 with steps and acceptance criteria, in dependency order.
- **Skills** in `ia/skills/`:
  - `orchestrate-implementation.md` — the process to follow (this is your driver).
  - `implement-typescript.md` — how to write code (red/green/refactor TDD, strict TS, React 19).
  - `code-review.md` — how the review step works.
  - `fix-code-review.md` — how the fix step works.

How to proceed:

1. Read the spec and plan in full, then read `ia/skills/orchestrate-implementation.md`.
2. **Follow the orchestrator skill** to drive the work milestone by milestone: implement with
   TDD and commit; run an **independent** code review (separate agent/context, given only the
   diff) and commit its report; fix findings test-first and commit; verify with `npm run check`
   yourself at every transition; update the plan; then stop at the human gate.
3. Start at the lowest milestone not yet done — that is **M0 (scaffold, tooling & deployment)**.
   Mirror the `abi_viewer` project's conventions (React 19 + Vite + strict TS + Biome + Vitest;
   `base: "/workout-planner/"`).

Constraints to honor throughout:

- **No new runtime dependencies** beyond `react` / `react-dom` (+ dev tooling). Small utilities
  (hash router, storage, markdown, content hash, timer, sound) are hand-rolled.
- All code, identifiers and UI copy in **English**.
- Commit at each step with the milestone prefix (e.g. `M0: scaffold project`) and the required
  co-author trailer; branch per milestone, never build on the default branch directly.
- Do not expand scope or invent spec decisions — if something is unspecified, pause and ask.

Begin by confirming the plan for M0, then implement it.

---
