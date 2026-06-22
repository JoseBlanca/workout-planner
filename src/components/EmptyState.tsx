// Shared empty / edge-state UX for the three catalogs (spec §7.1). It distinguishes
// three cases so the user is never left staring at a bare "no results":
//   - still loading the seed → a neutral loading note;
//   - a search/filter that matched nothing → a "no match" note (don't suggest
//     creating, the catalog isn't empty);
//   - a genuinely empty catalog → a friendly prompt PLUS the create action, so the
//     first thing a new user sees is how to start.

import type { ReactNode } from "react";

interface EmptyStateProps {
  /** Whether the seed has finished loading (before that, show the loading label). */
  readonly loaded: boolean;
  /** Whether the catalog has ANY items (regardless of the current filter). */
  readonly hasAny: boolean;
  readonly loadingLabel: string;
  /** Shown when the catalog has items but none match the current search/filter. */
  readonly noMatchLabel: string;
  /** Shown when the catalog is genuinely empty. */
  readonly emptyLabel: string;
  readonly createHref: string;
  readonly createLabel: string;
}

export function EmptyState({
  loaded,
  hasAny,
  loadingLabel,
  noMatchLabel,
  emptyLabel,
  createHref,
  createLabel,
}: EmptyStateProps): ReactNode {
  if (!loaded) {
    return <p className="app-shell__note">{loadingLabel}</p>;
  }
  if (hasAny) {
    return <p className="app-shell__note">{noMatchLabel}</p>;
  }
  return (
    <div className="empty-state">
      <p className="app-shell__note">{emptyLabel}</p>
      <a className="button" href={createHref}>
        {createLabel}
      </a>
    </div>
  );
}
