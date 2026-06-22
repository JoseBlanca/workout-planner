# Skill: Implement TypeScript (TDD-first)

Implement a feature in this React 19 + TypeScript + Vite project following strict
best practices, driven by **red/green/refactor TDD** wherever it is feasible.

This skill assumes the toolchain is already set up (strict `tsconfig`, Biome, Vitest)
as described in the project spec. It is about *writing code*, not scaffolding.

## The loop: red → green → refactor

For every unit of behavior, do the smallest possible cycle:

1. **RED** — write one failing test that describes the next tiny behavior. Run it and
   *watch it fail* (`npm run test:watch`). A test that has never been red proves nothing.
   - The failure must be for the right reason (assertion fails), not a typo or import error.
2. **GREEN** — write the *minimum* code to make that test pass. Resist building ahead.
3. **REFACTOR** — with the test green, clean up names, extract helpers, remove duplication.
   Re-run; stay green. The refactor step is **not optional** — it is where the design improves.

Keep each iteration tiny (one behavior). Small steps make failures obvious and debugging trivial.

### When TDD applies (and when it doesn't)

- **TDD-first (always):** pure domain logic — `domain/` (content hash, merge/dedup, step
  expansion, run state machine), `lib/` utilities (markdown renderer, storage serialization,
  export/import, timers). These are pure functions with clear inputs/outputs: ideal for TDD.
- **TDD when practical:** React components with logic worth asserting (the run view's state
  transitions). Test behavior via the public surface, not implementation details.
- **Manual verification is fine for:** pure presentational styling, layout, visual polish.
  Don't write brittle snapshot tests for markup. Note in your summary what you verified by hand.

**Design pure-first:** push logic into pure functions in `domain/`/`lib/` and keep components
thin. Pure functions are both easier to test and easier to get right.

## Types are the design

- **Write the domain types before the implementation.** Types force you to think about shape
  before behavior. The spec's domain model is the starting point.
- **`interface` for object shapes**; **`type` for unions, intersections, and computed types.**
- **Discriminated unions for state and results.** Use a required, consistent discriminant
  (`kind`, `status`, `ok`) and let narrowing do the work. Add an exhaustiveness check so a new
  variant fails to compile until handled:

  ```ts
  function assertNever(x: never): never {
    throw new Error(`Unhandled variant: ${JSON.stringify(x)}`);
  }
  switch (step.kind) {
    case "set": return renderSet(step);
    case "rest": return renderRest(step);
    default: return assertNever(step); // compile error if a kind is added
  }
  ```

- **`unknown`, never `any`.** Narrow `unknown` with type guards. `any` is a Biome error here.
- **Avoid `enum`** — use `as const` objects or union literals.
- **`readonly` by default** for fields/params that shouldn't mutate; prefer immutable updates.
- **Explicit return types on exported functions** — they are the contract and prevent drift.
- **Branded types** for values that are structurally identical but semantically different
  (e.g. `ContentHash = string & { readonly __brand: "ContentHash" }`).

## Error handling

- **Discriminated unions for expected failures** (bad import file, unresolved exercise ref):
  `type ImportResult = { ok: true; merged: Counts } | { ok: false; error: string }`.
- **Throw real `Error` objects for bugs** (programmer errors / invariant violations), never strings.
- Exceptions = bugs; discriminated unions = expected, recoverable failures.

## React 19 specifics (this is a static, client-only SPA)

- No Server Components / Server Actions — the app is fully static for GitHub Pages. Everything
  is a client component.
- **Rely on the React Compiler if enabled**; otherwise reach for `useMemo`/`useCallback` only
  when a real measurement or obvious hot path justifies it. Don't pre-memoize.
- **Keep components small and single-purpose**; isolate interactivity (timers, forms) into
  small components. Lift pure logic out of components into `domain/`/`lib/`.
- **Custom hooks** (`useX`) wrap stateful concerns (e.g. `useCountdown`, `useStore`). Hooks call
  hooks unconditionally at the top level; keep effects minimal and clean up timers/listeners.
- **State that outlives the component** (blocks, workouts, run) lives in the storage layer, not
  scattered in component state. Subscribe to it (e.g. `useSyncExternalStore`) rather than copying.
- Type props with `interface`; avoid `React.FC`. Children as `ReactNode`.

## Testing practices (Vitest)

- **Prefer real code over mocks.** Mocks are a parallel codebase that drifts from reality.
  - No mocking of internal modules — if A calls B, exercise both.
  - Mock only at system boundaries (`localStorage`/IndexedDB if needed, `fetch`, timers, clipboard).
    Prefer fakes/in-memory implementations over hand-mocked APIs.
  - Use `vi.useFakeTimers()` for countdown/timer logic instead of waiting in real time.
  - For DOM, use the `jsdom` environment per-file (`// @vitest-environment jsdom`).
- **Test behavior, not internals.** Assert on the public surface and observable outcomes.
- **Cover the priorities:** core logic and data transformations (high), error/edge cases and
  boundaries — empty lists, single item, zero reps/seconds, missing references, duplicate import
  (high/medium). Don't test private functions directly.
- Tests mirror the source tree by name under `tests/`. Fixtures (sample exports, seed JSON) in
  `tests/fixtures/`.

## Code organization & naming

- One module = one concern. Types live near the code that uses them, not a global `types/`.
- No barrel `index.ts` re-exports unless a module is a deliberate public API.
- Functions do one thing and read without scrolling. Pure functions in the core; side effects
  (DOM, storage, audio) at the edges.
- Export only what is needed; everything else is freely refactorable.
- Files `kebab-case.ts`/`.tsx`; types `PascalCase`; functions/vars `camelCase`; true global
  constants `UPPER_SNAKE_CASE`.

## Definition of done (run before declaring a unit complete)

- [ ] Every new behavior has a test that was seen to fail, then pass.
- [ ] `npm run check` is green (tsc + Biome + Vitest) — no type errors, no lint warnings.
- [ ] No `any`; no unjustified `!` non-null assertions.
- [ ] Edge cases for this unit are covered (empty / single / boundary / malformed).
- [ ] The refactor step happened: no obvious duplication or dead code left behind.
- [ ] Public exported functions have explicit return types.
- [ ] Anything verified manually (visual/layout) is noted, not silently skipped.
