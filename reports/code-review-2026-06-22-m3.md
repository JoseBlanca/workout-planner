# Code Review Report — 2026-06-22 (Milestone M3 — Exercises)

## Summary

Independent adversarial review of M3 (markdown renderer, seed loading, exercise
catalog + editor). I tried hard to break the markdown renderer — the
`dangerouslySetInnerHTML` sink — with ~20 XSS payloads (scheme bypasses, entity
obfuscation, attribute breakout, pathological inputs). **No XSS bypass was found:
the renderer is genuinely safe** (escape-first ordering and the unescape→scheme-check→re-escape
href path all hold). `npm run check` PASS, `npm run build` emits the seed JSON and
all four SVGs under `dist/`.

The notable defects are not in the renderer but in the editor's save/dedup flow and
in image persistence.

Issue counts: **CRITICAL 0 · HIGH 1 · MEDIUM 3 · LOW 2.**

## Findings

### [HIGH] Saving an exercise identical to an existing one navigates to a dead "not found" page

**File:** `src/components/ExerciseEditor.tsx:121-143`
**Description:** `handleSave` generates a fresh UUID, builds the device exercise,
appends it to the store, then calls `navigateTo(exercise.id)` with that UUID. But
the merged catalog dedups by content hash with seed merged first, so an exercise
whose content equals an existing seed (or device) item is collapsed onto the
existing item's id — the new UUID does **not** survive into the merged catalog.
The detail route then does `exercises.find((e) => e.id === id)` (`ExerciseEditor.tsx:65`),
finds nothing, and renders the `missing` state: *"This exercise could not be found."*
Verified with a throwaway test: seed `push-up` + a content-identical device exercise
with id `uuid-1234` → `buildCatalog` returns ids `['push-up']`; `find(uuid-1234)` is
`undefined`.
**Impact:** The spec's headline dedup path ("identical save dedups", §6.1, §7.2)
produces a confusing "not found" page instead of showing the (correctly deduped)
exercise. The save *did* work, but the UX says it failed. This is exactly the
documented immutability/dedup behavior, so it will be hit routinely (e.g. re-saving
a seed exercise unchanged, or saving the same thing twice).
**Repro input:** Open any seed exercise (e.g. Push-up) in the editor and press
"Save as new exercise" without changing anything.
**Suggested fix:** After save, resolve the navigation target by content hash, not by
the freshly minted UUID — look up the merged catalog for the entity whose
`contentHash === exercise.contentHash` and navigate to *that* id (the surviving one).

### [MEDIUM] Pasted image bytes are persisted to localStorage as well as IndexedDB (quota risk, spec deviation)

**File:** `src/components/ExerciseEditor.tsx:126-136` (with `src/lib/store.ts:151`)
**Description:** `buildExercise` keeps the full `image.dataUrl` base64 on the device
exercise object, and `handleSave` writes that object into the store via
`storeApi.setStore`, which `JSON.stringify`s the entire `PersistedStore` (including
the dataUrl) into localStorage. The IndexedDB `put` is an additional "best-effort"
copy. Spec §6.1 is explicit: "the lightweight JSON entities stay in localStorage"
while pasted image bytes live in IndexedDB — here the bytes live in *both*.
**Impact:** A handful of pasted images can blow the ~5 MB localStorage quota; the
content hash and in-memory display still work, but persistence is fragile and
diverges from the documented storage design. (The quota failure itself is handled —
`save` returns `{ok:false}` and the editor surfaces an error — so this is not data
loss, but it defeats the reason IndexedDB was chosen.)
**Suggested fix:** Strip `image.dataUrl` (keep only a marker / the IndexedDB key)
before persisting to localStorage, and rehydrate from IndexedDB on load. If full
rehydration is genuinely deferred to M7, at minimum don't write the base64 into
localStorage.

### [MEDIUM] A `*`/backtick in a link URL injects emphasis/code markup into the href attribute

**File:** `src/lib/markdown.ts:85-99`
**Description:** `renderInline` runs the link replacement first, emitting
`<a href="...">`, then runs the bold/italic replacements over the *whole* output
string — including the just-emitted href attribute value. A URL containing `*`
therefore gets `<em>`/`<strong>` tags spliced into the attribute.
**Repro input:** `[x](https://e.com/*onmouseover*=x)` →
`<a href="https://e.com/<em>onmouseover</em>=x" rel="noopener noreferrer">x</a>`.
**Impact:** Not XSS — the `<em>` sits inside a quoted attribute value, so the browser
treats it as literal text and does not open a new tag (I verified the `<`/`>` here are
the only raw angle brackets and they are inside the quotes). But the rendered link is
broken: clicking it navigates to a corrupted URL. A correctness/robustness bug, not a
security one.
**Suggested fix:** Tokenize so emphasis is not applied to already-emitted tag
attributes (e.g. process links last, or protect emitted anchors with placeholders
before the emphasis pass).

### [MEDIUM] Catalog "Remove" does not guard references / list affected blocks

**File:** `src/components/ExerciseCatalog.tsx:27-33, 70-75`
**Description:** Removal is a plain `window.confirm` + `filter` by id. Spec §7.1
requires that removing an entity still referenced elsewhere "warns and lists what
would be affected", leaving a clearly-marked missing placeholder. The code comment
acknowledges this is structured for M4 to add the checks.
**Impact:** A device exercise referenced by a (future) block can be removed silently
with no warning. In M3 there are no blocks UI yet, so nothing references exercises —
but the M3 deliverable explicitly lists "removal guards references", and this does
not. Acceptable to defer only if the milestone owner agrees; flagged because it is a
named deliverable line item, not just roadmap.
**Suggested fix:** When blocks land (M4), scan `blocks` for items referencing the id
and surface the affected list in the confirmation; track as a known gap until then.

### [LOW] Merge recomputed on every render of `useExercises`

**File:** `src/components/use-exercises.ts:44-50`
**Description:** `buildCatalog(seed, deviceCatalog)` (which recomputes every entity's
content hash via `mergeCatalog`) runs on every render, as does `allTags` /
`filterExercises` in the catalog. No memoization.
**Impact:** Negligible for a small catalog; only a concern if catalogs grow large.
Not a correctness bug. Mentioned for completeness.
**Suggested fix:** `useMemo` the merge on `[seed, device]` if profiling ever shows it.

### [LOW] Catalog rows keyed by `exercise.id`, which is not guaranteed unique pre-merge

**File:** `src/components/ExerciseCatalog.tsx:115`
**Description:** Rows use `key={exercise.id}`. The merge (`freeId`) guarantees unique
ids in the *merged* catalog, so this is fine today. Noting only that the safety
depends on the merge invariant, not on anything local to the component.
**Impact:** None currently; would surface only if a non-deduped list were ever passed
in. No action required while the catalog always comes from `buildCatalog`.

## Renderer security verification (the primary objective)

I probed the renderer with throwaway tests (deleted) covering:

- Scheme bypass: `javascript:`, `  JaVaScRiPt:`, `java\tscript:`, `java\nscript:`,
  `vbscript:`, `data:text/html,...`, leading-space variants → **all degrade to
  escaped plain text, no anchor emitted.** Correct.
- Entity-obfuscated schemes: `[x](java&#9;script:...)`, `[x](&#106;avascript:...)`,
  `[x](&#x6a;avascript:...)` → the `&` is escaped to `&amp;` *before* the link pass,
  and `unescapeForUrl` only reverses the five entities the renderer itself produced
  (not numeric character references), so `&#9;`/`&#106;` are never decoded into a
  scheme. They render as inert relative URLs with `&amp;` re-escaped. **No bypass.**
- Attribute breakout: `[x](" onmouseover="...)`, `[x](mailto:a@b.com" onmouseover="x)`,
  `[x](https://e.com" onmouseover="alert(1)/x)` → the `"` is escaped to `&quot;` before
  the link pass and stays escaped in the output; the attribute is never broken out of.
  **No bypass.** (A naive `on\w+=` regex *appears* to match, but the handler name sits
  inside an escaped, quoted value and cannot fire.)
- Code/bold/link interaction: backticks and `*` cannot smuggle a tag; `<code>` content
  stays escaped. (One non-security corruption — see the MEDIUM `*`-in-href finding.)
- Pathological inputs (`"[".repeat(5000)`, `"*".repeat(5000)`, `"`".repeat(5000)`,
  `"[x](".repeat(2000)`, 100k chars): **none throw**, no catastrophic backtracking.

The XSS tests in `tests/lib/markdown.test.ts` are honest: rejected-scheme cases assert
`not.toContain("<a ")` and `not.toContain('href="javascript:')` (true negatives, not
tautologies), and `buildExercise` dedup is asserted with two ids → one hash
(`exercise-editor-helpers.test.ts:83-89`).

## Files reviewed

- `src/lib/markdown.ts` — full XSS probing (see above); only the `*`-in-href output
  corruption found.
- `src/data/seed.ts` — `loadSeed` swallows all errors → empty catalog; `parseSeedExercises`
  rejects malformed/missing-name/non-string-id entries; recomputes hashes; `withBase`
  join handles trailing/leading slashes for `/workout-planner/`. Solid.
- `src/components/exercise-editor-helpers.ts` — `buildExercise` is pure & id-injected;
  blank optionals dropped per `exactOptionalPropertyTypes`; `pickImageItem` rejects
  text-only and picks the first image. Correct.
- `src/components/exercise-filter.ts` — case-insensitive name/tag/text match, tag AND
  query, empty→all, safe under `noUncheckedIndexedAccess`. Correct.
- `src/components/use-exercises.ts` — loads seed once (cancellable effect, empty deps),
  subscribes via `useStore`; no stale closure / infinite loop. (Merge un-memoized — LOW.)
- `src/components/ExerciseCatalog.tsx` — remove is device-only with confirm but no
  reference guard (MEDIUM).
- `src/components/ExerciseEditor.tsx` — name required before save (enforced in
  `handleSave`); paste clears via `onClear`; FileReader/IndexedDB failures handled
  (resolve null / `.catch`); `dangerouslySetInnerHTML` fed only `renderMarkdown`.
  Save-dedup navigation is the HIGH bug.
- `src/components/App.tsx` — `new` create-mode id vs UUID device ids cannot collide.
- `public/exercises/exercises.json` + `images/*.svg` — parses; all four referenced SVGs
  exist; blocks.json/workouts.json are `[]` stubs as intended.
- Tests (`markdown`, `seed`, `exercise-editor-helpers`, `exercise-filter`,
  `exercise-views-smoke`) — honest, can fail, cover the risky paths.

## Checks

- `npm run check`: **PASS** (tsc + Biome + Vitest, 153 tests).
- `npm run build`: **PASS** — `dist/exercises/exercises.json` and
  `dist/exercises/images/{push-up,plank,squat,mountain-climber}.svg` all present.
