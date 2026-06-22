# Skill: Fix Code Review Findings

Work through a code-review report, resolving findings **one at a time**. For each, decide
whether to fix as suggested, fix differently, or defer. Behavior changes are driven by tests
(red/green). Write a resolution report when done.

## Procedure

1. **Read the review report** from `reports/`.
2. **Read the source and tests** referenced by the findings.
3. **Process findings in severity order** (critical first), one at a time. For each, present:

   ```
   ### [SEVERITY] Title
   File: path:line
   Problem: (one sentence)
   Suggested fix: (brief)

   Options:
   a) Fix as suggested
   b) Fix differently — (describe the alternative)
   c) Defer — needs input because: (reason)
   ```

   **Wait for the user to choose before proceeding.** Do not batch fixes or assume the user
   wants every suggestion applied.

4. **Apply the chosen fix, test-first when behavior changes:**
   - **RED:** if the finding is a bug or behavior change, first add/adjust a test that
     reproduces it and *fails for the right reason* (it encodes the bug). Run it; see it red.
   - **GREEN:** make the minimal edit so the test passes.
   - **REFACTOR:** tidy the change; stay green.
   - Run `npm run check` (tsc + Biome + Vitest) after each fix. If it fails, fix that before
     moving on.
   - Pure type-only or naming fixes with no behavior change don't need a new test, but must
     still pass `npm run check`.

5. **After all findings are processed**, write the resolution report.

## Fix guidelines

- **Minimal diffs.** Fix exactly the finding; don't refactor unrelated code or sneak in
  improvements (especially for findings the user chose to defer).
- **A bug fix without a failing-first test is incomplete** — the regression test is what proves
  the bug existed and stays fixed.
- **Preserve the public API.** Don't rename exported types/functions unless the finding calls
  for it. Internal renames are fine.
- **Don't fix what isn't broken.** If the user says defer, move on.
- If a "fix" turns out to contradict the code's actual intent, stop and surface that rather
  than forcing the change.

## Resolution report format

Write to `reports/fix-review-YYYY-MM-DD.md`:

```markdown
# Fix Review Report — YYYY-MM-DD

Based on: `reports/code-review-YYYY-MM-DD.md`

## Summary

<How many findings: fixed as suggested, fixed differently, deferred>

## Resolutions

### [SEVERITY] Title of finding

**Resolution:** Fixed as suggested / Fixed differently / Deferred
**What was done:** 1-2 sentences (or why deferred)
**Files changed:** `src/file.ts`, `tests/file.test.ts`
**Test added/updated:** yes/no — what it asserts (and that it was red first)
**Check result:** PASS / FAIL

(repeat per finding)

## Final check

- `npm run check`: PASS / FAIL
```
