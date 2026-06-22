# Code Review Report — 2026-06-22 (Milestone M2)

## Summary

Reviewed M2 (persistence + hash router + app shell) of `workout-planner`: `src/lib/store.ts`,
`src/lib/image-store.ts`, `src/lib/router.ts`, `src/lib/use-store.ts`, `src/components/App.tsx`,
and the accompanying tests/fakes. The code is generally careful and well-documented, and most
adversarial paths (corrupt JSON, wrong shape, quota errors, migration fallback, snapshot
stability, listener add/remove) are handled correctly and honestly tested. One **CRITICAL** bug
was found: a malformed percent-escape in the URL hash makes `parseRoute` throw, contradicting its
"never throws" contract and crashing the app during render. Counts: **1 Critical, 0 High,
2 Medium, 2 Low.**

## Findings

### [CRITICAL] `parseRoute` throws `URIError` on a malformed percent-escape, crashing the app

**File:** `src/lib/router.ts:40` (`segmentsOf`, the `decodeURIComponent(segment)` call), reached
via `parseRoute` (`src/lib/router.ts:44`) and `useRoute` (`src/lib/router.ts:104-105`).
**Description:** `segmentsOf` maps each path segment through `decodeURIComponent`, which throws
`URIError: URI malformed` on an invalid `%` sequence. The function/`parseRoute` docstrings both
promise "Never throws", but they do. `useRoute` calls `parseRoute(window.location.hash)` directly
in the render path, so a malformed hash throws during render.
**Repro (verified with a throwaway test, now deleted):**
`parseRoute("#/exercises/%E0%A4%A")` → `URIError: URI malformed` (not caught anywhere).
A user can hit this just by typing/pasting/bookmarking a URL like
`https://…/#/exercises/%E0%A4%A`, or via any stray `%` in the hash (e.g. `#/blocks/50%`).
**Impact:** The entire app throws during render and shows a blank screen / unrecoverable error —
there is no error boundary. This is a denial-of-service from a trivially-craftable URL, and a
direct violation of the router's documented contract and the M2 acceptance criterion
("Tests: … unknown → default", implying robust parsing).
**Suggested fix:** Wrap the per-segment `decodeURIComponent` in a try/catch that returns the raw
segment (or causes `parseRoute` to fall back to `DEFAULT_ROUTE`) on `URIError`. Add a test feeding
a malformed escape and asserting `DEFAULT_ROUTE` (no throw).

### [MEDIUM] `load` accepts partial/garbage element data and a malformed `currentRun` shape silently

**File:** `src/lib/store.ts:71-82` (`isPersistedStore`) and `:80` (`currentRun` guard).
**Description:** The structural guard is deliberately shallow — it accepts any arrays for
`exercises`/`blocks`/`workouts` and accepts *any* plain object for `currentRun`. So
`currentRun: { foo: 1 }` (no `status`/`currentStepIndex`/`workoutId`) loads as a valid `WorkoutRun`
with `recovered: false`, and arrays full of malformed entities load unchanged. The code comments
call this intentional ("element validity is the domain layer's concern"), which is a defensible
design choice, but it means a corrupt `currentRun` object is handed to the run state machine in
M4 as if valid, with no `recovered` signal. Worth a deliberate decision now rather than a
surprise later.
**Impact:** Garbage `currentRun` survives a reload and will likely crash or misbehave the run view
in a later milestone instead of being safely reset. Not data loss today, but a latent trap.
**Suggested fix:** Either validate `currentRun`'s discriminant minimally (`status` ∈
{running,paused,finished} and `currentStepIndex` is a number) and reset it to `null` (with
`recovered: true`) when malformed, or explicitly document that run-state validation is deferred to
M4 and add a guard there.

### [MEDIUM] `migrate`'s v0→v1 path mutates nothing but relies on stamping; a v0 payload missing arrays is silently rejected, not migrated

**File:** `src/lib/store.ts:92-103`.
**Description:** `migrate` spreads `raw` and stamps `schemaVersion`, then runs `isPersistedStore`.
For the only currently-supported old version (0), this is fine. But because the validation is the
*current* shape, a genuinely old v0 payload that legitimately lacked, say, a `workouts` array
(plausible for a real v0) would fail `isPersistedStore` and route to the default with
`recovered: true` rather than being migrated (e.g. by defaulting the missing array). This is
acceptable today since v0 and v1 share fields per the comment, but the "stepwise migration" seam
does not actually fill gaps — it only re-stamps and re-validates. Confirm this matches the real v0
shape before relying on it.
**Impact:** A future/real older payload that is structurally incomplete is discarded as corrupt
instead of upgraded — silent data loss on migration. Low likelihood now (no real v0 exists), hence
Medium not High.
**Suggested fix:** When adding the first real migration, transform `raw` to fill defaults *before*
validating, and add a test with a v0 payload missing a field to prove it is upgraded, not reset.

### [LOW] `decodeURIComponent` is applied to non-id segments (head), wasting work and widening the throw surface

**File:** `src/lib/router.ts:40`.
**Description:** Every segment is decoded, including the route head (`exercises`, `blocks`, etc.),
which never needs decoding. Beyond the critical throw issue above, decoding the head is
unnecessary and means even a malformed *first* segment (e.g. `#/%`) throws before any routing.
**Impact:** Minor; mostly subsumed by the critical fix. Decoding only the param segment(s) would
narrow the blast radius.
**Suggested fix:** Decode only the param segment(s), inside the same try/catch added for the
critical fix.

### [LOW] `STORE_KEY` is duplicated as a string literal in a test instead of imported

**File:** `tests/lib/use-store.test.ts:56,59` (`"workout-planner/store"` hardcoded) vs the exported
`STORE_KEY` constant in `src/lib/store.ts:17`.
**Description:** The cross-tab test hardcodes the storage key string rather than importing
`STORE_KEY`. If the key ever changes, this test silently keeps passing against the stale literal
(it dispatches a `storage` event for the old key) while exercising nothing meaningful.
**Impact:** Test rot risk; the assertion `expect(listener).toHaveBeenCalled()` could pass for the
wrong reason after a key rename. Not a current bug.
**Suggested fix:** Import and use `STORE_KEY` in the test.

## Files reviewed

- `src/lib/store.ts` — load/save resilience: corrupt JSON, non-object/array/null, non-number
  `schemaVersion`, missing key (correctly NOT `recovered`), quota/security on save (caught), and
  migration seam (older→migrate, newer→null→default). Shallow element validation is intentional
  but flagged (Medium).
- `src/lib/router.ts` — `parseRoute`/`formatRoute` round-trip, segment splitting, too-many-segments,
  `#/run` (no id → default), `#/settings/x` (→ default), `assertNever` on format switch. Found the
  CRITICAL `decodeURIComponent` throw.
- `src/lib/use-store.ts` — stable cached snapshot, save-failure does NOT swap snapshot or notify
  (correct), first-subscriber adds / last-unsubscriber removes the `storage` listener (correct, no
  leak), import-time `load()` guarded by `resolveStorage`. No tearing risk; `getSnapshot` reference
  is stable. Solid.
- `src/lib/image-store.ts` — `get` resolves the extracted value on `tx.oncomplete` (after request
  `onsuccess` sets it — ordering correct), `db.close()` on complete, missing key → `undefined`,
  `result instanceof Blob` guard reasonable, `onerror`/`tx.onerror` reject with real `Error`. No
  type unsafety. Solid.
- `src/components/App.tsx` — nav links, route switch with `assertNever` default, thin placeholders.
  Inherits the router crash via `useRoute` but is otherwise correct.
- `tests/fakes/indexed-db.ts` — event ordering is faithful: `onsuccess` (single `queueMicrotask`)
  fires before `oncomplete` (double-nested `queueMicrotask`), and `onupgradeneeded` runs before
  `onsuccess` on first open. The passing image-store tests genuinely exercise the production path.
- `tests/fakes/storage.ts` — `failOnSet` faithfully simulates a quota/security throw on `setItem`.
- `tests/lib/store.test.ts`, `router.test.ts`, `image-store.test.ts`, `use-store.test.ts`,
  `components/app-smoke.test.tsx` — assertions are real and can fail (verified the suite is green
  and the probe failed as expected). **Critical untested path:** malformed percent-escape in
  `parseRoute` (the CRITICAL above). Other gaps: no test that a malformed `currentRun` object is
  handled, and no test that the `head` segment alone with a stray `%` is safe.

## Checks

- `npm run check`: **PASS** (tsc + Biome clean, 89 tests pass across 9 files).
- `npm run build`: **PASS** — `dist/` emitted (`dist/index.html`, `dist/assets/index-*.js`,
  `dist/assets/index-*.css`).
- Throwaway probe `parseRoute("#/exercises/%E0%A4%A")` reproduced `URIError: URI malformed`;
  probe deleted. `git status` shows only this report as an untracked change.
