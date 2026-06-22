# Code Review Report — 2026-06-22 (M1: domain/lib)

## Summary

Independent adversarial review of milestone M1 (`src/domain/types.ts`, `src/lib/hash.ts`,
`src/domain/content-hash.ts`, `src/domain/merge.ts` and their tests). M1 is pure domain/lib
logic: content hashing and the seed/import merge. `npm run check` is green (tsc + Biome +
55 vitest tests pass). Canonicalization, hash recursion, within-batch dedup, reference
remapping, unresolved-ref handling and input immutability are all correct and well covered.

One serious bug was found: the merge assumes entity ids are unique within the merged catalog,
but nothing enforces that. An incoming entity that shares an id with an existing entity but has
different content produces a catalog with duplicate ids, and the `id -> hash` lookup maps then
silently collapse to last-wins — corrupting block/workout hashing and, in the worst case,
deduping away (losing) a genuinely new block or workout.

Issue counts: 1 CRITICAL, 0 HIGH, 2 MEDIUM, 1 LOW.

## Findings

### [CRITICAL] Id collision across existing/incoming corrupts child-hash lookups and can silently drop imported entities

**File:** `src/domain/merge.ts:88-96, 123-125, 144-146`
**Description:** Dedup is purely content-hash based, so two entities with the **same id but
different content** are both kept in `merged` (different hashes → both "added"). The child-hash
lookup maps are then built with `new Map(merged.map((e) => [e.id, hash(e)]))`
(lines 123-125 for exercises, 144-146 for blocks). A `Map` keyed by a duplicated id keeps only
the **last** entry, so every reference to that id resolves to the last entity's content hash,
not the one actually intended.

Reproduced: existing catalog `{ ex "e1"=Push, block b1 -> e1 }`; import
`{ ex "e1"=Pull, block b2 -> e1 }` (b2 is genuinely new content referencing a same-id-different-
content exercise). After merge:
- the exercise list contains two entries both with `id "e1"` (Push and Pull);
- `exHashById` collapses to the "Pull" hash;
- b1 (originally hashing against Push) and b2 (against Pull) now hash identically, so **b2 is
  deduped into b1 and the imported block disappears** (`blocks.added=0, deduped=1`), with no
  `unresolved` entry and no error.

**Impact:** Data loss / silent corruption on import. An import of a JSON file authored on
another device (independently generated ids) or a seed slug reused for different content can
make existing blocks/workouts hash against the wrong child content and can drop a distinct
imported block/workout entirely. The spec's merge rule (§6.1) is content-hash based and does
not contemplate id collisions, but the implementation implicitly relies on id uniqueness within
`merged` and provides no guard.

**Suggested fix:** Don't trust id uniqueness across sources. Either (a) detect a collision —
an incoming id that already exists with a different content hash — and remap the incoming entity
to a fresh id (updating downstream references via the existing remap machinery), or (b) build
the child-hash lookup keyed in a collision-safe way and reject/flag duplicate ids. Add a test
covering "same id, different content" for exercises and blocks.

### [MEDIUM] Output entities can carry a stale `contentHash` field (only incoming entities are recomputed)

**File:** `src/domain/merge.ts:79, 126-133, 147-151`
**Description:** Incoming blocks/workouts get `contentHash` recomputed (lines 132, 150), but
**existing** entities are copied into `merged` verbatim (`[...existing]`, line 79) with whatever
`contentHash` the caller supplied. Dedup itself is unaffected because it recomputes via `hashOf`,
but the returned catalog's stored `contentHash` field is not guaranteed to match a fresh
recomputation for existing entities. In the normal unique-id case the values happened to match in
testing, but the field is authoritative for nothing the merge guarantees.

**Impact:** Downstream consumers (export "with its contentHash" per spec §6.1, future dedup that
trusts the stored field) may read an inconsistent or stale hash. Low blast radius today (M1 has
no persistence/export) but it is a latent correctness hazard.

**Suggested fix:** Recompute and stamp `contentHash` on every entity placed in the output
catalog (existing and incoming alike), so the stored field is always consistent with the
canonical content under the merged lookup.

### [MEDIUM] `mergeCatalog` recomputes the entire accumulated catalog only to gather unresolved refs

**File:** `src/domain/merge.ts:224-226`
**Description:** After folding all sources, `mergeCatalog` calls `mergeImport(acc, EMPTY_CATALOG)`
purely to populate `unresolved`. This re-hashes and re-dedups every entity in the accumulated
catalog a second time. It is correct (verified: dangling refs reported exactly once; counts come
from the fold, not this extra call) but wasteful, and it couples "collect unresolved" to the full
merge path. With large seed catalogs this doubles the hashing work of the final step.

**Impact:** Unnecessary O(catalog) extra work; no behavioral bug. Maintainability: a reader must
reason about why a no-op import is run.

**Suggested fix:** Factor unresolved-ref detection into a small standalone pass over a catalog and
call it directly, instead of routing through `mergeImport(acc, EMPTY_CATALOG)`.

### [LOW] `MISSING_REF` sentinel uses an `as ContentHash` cast

**File:** `src/domain/content-hash.ts:23`
**Description:** `const MISSING_REF = "<<missing>>" as ContentHash;` asserts a brand the value
did not earn from `toContentHash`. This is acceptable and even deliberate (the sentinel must be
distinct from any real hash). Verified collision-safe: real hashes are `cyrb53(...).toString(36)`
which is `[0-9a-z]+` and can never contain `<`, so `"<<missing>>"` cannot collide with a genuine
hash.

**Impact:** None functionally. Noted only as the one place a brand is fabricated; the choice is
sound and well-commented.

**Suggested fix:** Optional — none required. If desired, route it through a tiny
`toContentHash`-adjacent constructor to keep all brand creation in one module.

## Files reviewed

- `src/domain/types.ts` — entity/union definitions, branded `ContentHash`, `assertNever`. All
  fields `readonly`; discriminated unions correct; matches spec §5.
- `src/lib/hash.ts` — `cyrb53` (deterministic, non-negative), `canonicalize`, `toContentHash`.
  Canonicalization verified collision/delimiter-safe: keys and string values both go through
  `JSON.stringify` (quoted/escaped), objects sort keys recursively at every depth, missing ===
  explicit-`undefined` (property omitted), null preserved and distinct from missing, array order
  and length preserved, holes/undefined → `null`. Could not construct a trivial collision.
- `src/domain/content-hash.ts` — `exerciseHash`/`blockHash`/`workoutHash`. Recursion is through
  child *content hashes* (not ids) via the lookup; order-sensitive (reorder changes the hash);
  pasted `dataUrl` included in the exercise hash; missing-ref sentinel deterministic and
  collision-safe.
- `src/domain/merge.ts` — `dedup`, `mergeImport`, `mergeCatalog`. Verified: re-import is a true
  no-op (existing ids preserved, correct deduped counts); same-content/different-id dedups and
  remaps block→exercise and workout→block refs; within-batch dedup + remap-before-block-dedup
  ordering is correct; inputs are not mutated (probed with frozen inputs — no throw); unresolved
  refs reported exactly once, entity kept not dropped, no crash; `mergeCatalog` counts accumulate
  correctly across >2 sources; empty-sources returns empty catalog. The id-collision case is the
  CRITICAL finding above.
- `tests/lib/hash.test.ts`, `tests/domain/content-hash.test.ts`, `tests/domain/merge.test.ts`,
  `tests/helpers.ts` — meaningful, assert real outcomes (not tautologies); `at`/`first` throw on
  missing elements (sound under `noUncheckedIndexedAccess`). Confirmed red-able by reasoning about
  the assertions. **Coverage gaps:** (1) no test for an incoming id that collides with an existing
  id under different content (the CRITICAL bug); (2) input immutability of `mergeImport` is
  asserted nowhere (it does hold — I verified by probing — but a freeze-based regression test is
  missing); (3) no test that the output `contentHash` field on existing entities is consistent
  after merge.

## Checks

- `npm run check`: **PASS** (tsc --noEmit clean; Biome clean, 17 files; vitest 55/55 passing).
- Scratch probes used during review were created under `tests/` and deleted; `git status` is
  clean (only this report is added, untracked, uncommitted).
