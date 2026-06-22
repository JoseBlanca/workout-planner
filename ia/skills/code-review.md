# Skill: Code Review

Perform a thorough review of the TypeScript/React codebase, looking for **real problems**:
bugs, edge cases, type-safety gaps, and design smells. Write a severity-rated report to
`reports/`. The review is about what the code *does*, not what it lacks.

## Review procedure

1. **Understand the scope** — what changed and why (the spec, the commit/PR description).
   Keep focus tight; a review that tries to cover everything covers nothing well.
2. **Read every changed source file** in `src/` carefully, line by line.
3. **Read the tests** for the changed code: what is covered, what is missing, and — critically —
   **were the tests ever red?** A test that can't fail proves nothing.
4. **Trace the data flows** end to end for this project's risky paths (see below).
5. **Run `npm run check`** (tsc + Biome + Vitest) and note any failures.
6. **Write the report** to `reports/code-review-YYYY-MM-DD.md`.

## What to look for

### Critical — Bugs & data loss

- **Persistence corruption** — localStorage/IndexedDB writes that can leave data in a partial
  or unparseable state; schema version mismatches not handled on read; quota-exceeded errors
  swallowed silently.
- **Merge / dedup correctness** — the content-hash merge (spec §6.1): does an identical import
  truly dedup? Are references *remapped* to the existing id, or left dangling? Can a re-import
  duplicate data? Does editing (which creates a new hash) behave as specified?
- **Content-hash mistakes** — non-deterministic canonicalization (object key order, undefined vs
  missing fields) producing different hashes for equal content, or collisions from omitting a
  defining field.
- **Run state machine** — step expansion that drops or duplicates a set/rest; off-by-one in
  step indexing; resume-from-storage landing on the wrong step; finishing early or never.
- **Timer bugs** — countdowns that drift, double-fire, keep running after unmount, or fire the
  end-sound at the wrong time.

### High — Edge cases & robustness

- **Empty / boundary inputs** — a block with one item, a workout with one block, zero reps,
  zero-second timers, empty catalog, empty/whitespace names.
- **Missing references** — a block item pointing at a removed exercise; a workout referencing a
  removed block. Spec requires a clearly-marked "missing" placeholder, not a silent break.
- **Malformed import files** — truncated/invalid JSON, wrong shape, unknown schema version,
  huge base64 images. Are they rejected with a specific, actionable error?
- **Unchecked index access** — with `noUncheckedIndexedAccess`, `arr[i]` is `T | undefined`;
  verify callers handle the `undefined`.
- **Pasted-image handling** — non-image clipboard content, very large images, paste cleared.

### Medium — TypeScript & React smells

- **Type-narrowing gaps** — `!`, `as`, or ignored `undefined` where the type system can't prove
  safety; discriminated unions without an exhaustiveness check.
- **Overly broad types** — `string`/`number` where a union or branded type is meant; return
  types wider than necessary; mutable fields that should be `readonly`.
- **React hazards** — missing/oversized effect dependencies; effects doing work that belongs in
  render or an event handler; state duplicated from the store instead of subscribed; keys that
  aren't stable; unnecessary `useMemo`/`useCallback` (or missing ones on a proven hot path).
- **Side effects in the core** — DOM/storage/audio reaching into `domain/` pure functions.
- **Excessive coupling / cognitive complexity** — functions that know too much about other
  modules (Biome flags complexity; confirm it's real).

### Low — Style & maintainability

- Magic numbers without a named constant; long functions doing several things; inconsistent
  patterns for the same task; missing JSDoc on non-obvious public API.

## What NOT to flag

- Stylistic preferences already enforced by Biome (formatting, import order).
- Missing features or scope — review what exists, not the roadmap.
- Test code style, unless a test is actually wrong, misleading, or can never fail.
- Micro-performance — only flag clear algorithmic problems (needless O(n²)), not micro-opts.

## Report format

Write to `reports/code-review-YYYY-MM-DD.md`:

```markdown
# Code Review Report — YYYY-MM-DD

## Summary

<2-3 sentences: what was reviewed; issue counts by severity>

## Findings

### [CRITICAL] Title of finding

**File:** `src/file.ts:NN`
**Description:** What the problem is, concretely.
**Impact:** What goes wrong if it isn't fixed.
**Suggested fix:** Brief direction, not a full implementation.

### [HIGH] / [MEDIUM] / [LOW] Title

(same structure)

## Files reviewed

- `src/file.ts` — what was checked
- `tests/file.test.ts` — coverage gaps / whether tests can fail

## Checks

- `npm run check`: PASS / FAIL (details if fail)
```

**Rules for the report:**

- One finding per issue — don't bundle unrelated problems.
- Every finding cites a specific file and line, and explains **impact**, not just the smell.
- Order by severity (critical first), then by file.
- If there are zero critical issues, say so explicitly — never inflate severity.
- Be specific and constructive: critique the code, propose a direction.
