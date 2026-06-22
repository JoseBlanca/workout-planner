// Shared pure helper for naming a DUPLICATED entity (Part B / M8), used by the
// block / workout catalogs and the editors' "Duplicate to edit" paths.
//
// THE BUG IT FIXES: a "Duplicate" action used a fixed `" (copy)"` suffix. Because
// entities dedup by content hash on merge (spec §6.1), duplicating the same source
// twice produced two byte-identical copies — the second deduped onto the first, so
// navigating to its freshly-minted id landed on a dropped id → a dead "not found"
// page. Giving each copy a DISTINCT name ("X (copy)", "X (copy 2)", …) makes its
// content (and therefore its hash) genuinely new, so it survives the merge.
//
// IMPORTANT distinction (do NOT apply this to the exercise editor's normal save):
// this forces uniqueness only for an EXPLICIT "Duplicate" action. The exercise
// editor's "Save as new" is allowed — by design — to dedup an UNCHANGED save onto
// its existing twin (immutable-exercise semantics, spec §6.1); that path keeps the
// name as-entered and relies on `resolveSaveTarget` to navigate to the twin.

const COPY_SUFFIX = " (copy)";

/**
 * Produce a copy name for `baseName` that is not in `existingNames`, using the
 * sequence "X (copy)", "X (copy 2)", "X (copy 3)", … The first free numbered slot
 * is chosen (gaps are filled), so each successive duplicate is genuinely distinct
 * and never dedups onto a prior copy. Comparison is case-sensitive and exact.
 */
export function uniqueCopyName(baseName: string, existingNames: readonly string[]): string {
  const taken = new Set(existingNames);
  const firstCandidate = `${baseName}${COPY_SUFFIX}`;
  if (!taken.has(firstCandidate)) {
    return firstCandidate;
  }
  // "(copy)" is taken: find the first free "(copy N)" with N >= 2.
  for (let n = 2; ; n++) {
    const candidate = `${baseName} (copy ${n})`;
    if (!taken.has(candidate)) {
      return candidate;
    }
  }
}
