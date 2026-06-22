# Skill: Orchestrate Implementation

Drive the implementation plan milestone by milestone as an **orchestrator**. For each
milestone you: implement (TDD), commit; launch an **independent** code review, commit its
report; launch a fix pass for the findings, commit; verify everything is green; update the
plan; and stop at a human gate. You coordinate — the real work is delegated to the three
worker skills.

- Plan: `devel/specs/.../*.md` and `devel/implementation_plans/workout-planner.md` (the source
  of milestones, steps and acceptance criteria).
- Workers (each is a separate skill, run in its own agent/context):
  - `ia/skills/implement-typescript.md` — the **maker** (red/green/refactor TDD).
  - `ia/skills/code-review.md` — the **reviewer** (adversarial, severity-rated report).
  - `ia/skills/fix-code-review.md` — the **fixer** (resolves findings, test-first).

## Core principles (why this is structured the way it is)

- **Single accountability point.** You (the orchestrator) own progress, commits, and the
  decision to advance. You do not silently change the plan or scope.
- **Independent verification.** The reviewer runs in a **separate agent with a fresh context**,
  and is given the **diff** plus the milestone's acceptance criteria — *not* the maker's
  reasoning. Self-review by the maker's own context is self-confirmation, not review.
- **The verifier is the gate, not a claim.** Never advance on an agent's say-so. Run the hard
  validator yourself — `npm run check` (tsc + Biome + Vitest) — and read the diff. A step is
  done only when the validator is green and the acceptance criteria are met.
- **Reliability compounds downward.** Chaining agents multiplies failure. Counter it with
  commits as checkpoints, idempotent steps, a bounded review↔fix loop, and human gates.
- **Keep the orchestrator's context lean.** Workers return concise structured summaries (and
  write reports/commits to disk); do not pull full worker transcripts into your context.
- **Small, focused commits.** One logical step per commit, conventional messages, always green.

## Preconditions (run once, before any milestone)

1. Confirm the repo is clean (`git status`). If dirty, stop and ask.
2. Identify the **next milestone**: read the plan; the lowest milestone not marked done whose
   dependencies are met. (This makes the skill resumable — re-running picks up where it left off.)
3. Confirm with the user which milestone to run, unless told to run a specific one or to
   proceed autonomously.

## Per-milestone loop

For the chosen milestone `Mx`:

### 1. Branch
- From the default branch, create `mx-<slug>` (e.g. `m3-exercises`). Never build directly on
  the default branch.

### 2. Implement (maker)
- Spawn a maker agent instructed to follow `ia/skills/implement-typescript.md` and implement
  exactly `Mx`'s steps from the plan — red/green/refactor, pure logic first, components thin.
  Scope it to this milestone only; do not pull work forward.
- When it returns, **you** run `npm run check`. If red, send it back to the maker with the
  failure output (bounded: ~2 attempts) before escalating.
- **Commit**: `Mx: implement <milestone title>` once green.

### 3. Review (independent reviewer)
- Compute the diff for the milestone (e.g. `git diff <base>..HEAD`).
- Spawn a **fresh** reviewer agent (separate context; a different model if available) instructed
  to follow `ia/skills/code-review.md`. Give it: the diff, the changed file list, and `Mx`'s
  acceptance criteria. Tell it its job is **adversarial — find real problems**; do not give it
  the maker's explanations.
- The reviewer writes `reports/code-review-<date>-mx.md`.
- **Commit**: `Mx: code review report`.

### 4. Fix (fixer)
- If the report has findings, spawn a fixer agent instructed to follow
  `ia/skills/fix-code-review.md` against that report.
  - **Default policy (autonomous):** auto-fix **critical** and **high** findings, each
    **test-first** (a failing test that encodes the bug, then the fix). Collect **medium/low**
    as recommendations for the human gate rather than silently applying them.
  - **Interactive policy:** if the user is driving, defer to the fixer skill's per-finding
    prompt instead.
- After fixes, **you** run `npm run check`. Commit: `Mx: address review findings`.

### 5. Re-verify loop (bounded)
- Re-run the reviewer on the new diff **only if** fixes were non-trivial. If it surfaces new
  critical/high findings, repeat step 4. **Cap at 3 review↔fix rounds.** If still not clean,
  stop and escalate to the user with a concise summary — do not loop forever.

### 6. Acceptance & manual checks
- Confirm `Mx`'s acceptance criteria. For UI milestones, run `npm run dev` / `npm run build` and
  note what you verified by hand (the validator can't see layout, real clipboard paste, audio).

### 7. Update the plan & close out
- Mark `Mx` done in the plan (and note any follow-ups deferred to a later milestone).
- **Commit**: `Mx: mark milestone complete`.
- **Human gate:** present a short milestone summary (what shipped, findings fixed vs deferred,
  check status) and ask whether to merge `mx-<slug>` into the default branch and proceed to the
  next milestone. Do not merge or auto-start the next milestone without approval, unless the
  user has explicitly asked for an autonomous multi-milestone run.

## Resilience & resumability

- **Idempotent:** every milestone reads the plan for its state; partial progress is recoverable
  from commits. If interrupted, re-run the skill — it resumes at the next unfinished milestone.
- **Checkpoints:** the commits in steps 2–7 are recovery points. Never amend across a gate.
- **Escalate, don't thrash:** if the maker can't go green in ~2 tries, or the review↔fix loop
  hits its cap, or acceptance can't be met, stop and surface the blocker with options.
- **Don't expand scope:** if a milestone reveals missing spec decisions, pause and ask — update
  the spec/plan deliberately rather than improvising.

## Commit conventions

- Prefix with the milestone: `M3: implement exercises catalog and editor`.
- One logical change per commit; the tree is green at every commit on the branch.
- Commit the review report and the plan update as their own commits (audit trail).
- End commit messages with the required co-author trailer.

## Anti-patterns (do not do these)

- Letting the maker review its own work, or reviewing in the same context that wrote the code.
- Advancing because an agent *said* it passed — always run `npm run check` yourself.
- Bundling a whole milestone (or several) into one giant commit.
- Auto-merging to the default branch without the human gate.
- Unbounded review→fix loops; silently applying low-priority or out-of-scope changes.
- Pulling full subagent transcripts into the orchestrator context (window overflow).

## Design notes / sources

This skill applies the orchestrator-worker pattern with an independent verifier and human gates:

- Orchestrator-worker pattern, failure modes (single point of failure, context overflow,
  reliability compounding), and resilience (idempotency, checkpoints, human gates):
  [Requesty](https://www.requesty.ai/blog/multi-agent-orchestration-patterns-that-work-in-production),
  [Beam](https://beam.ai/agentic-insights/multi-agent-orchestration-patterns-production).
- Independent/adversarial verification in a separate context (don't let the maker grade itself;
  give the verifier only the diff; verify with real tests, not claims):
  [MindStudio — verifier pattern](https://www.mindstudio.ai/blog/verifier-pattern-multi-agent-systems-independent-review),
  [Sonar — loop engineering needs verification](https://www.sonarsource.com/blog/loop-engineering-without-verification-is-just-automation/).
- Keep humans reading what the loop produced regardless of automation quality (same sources).
