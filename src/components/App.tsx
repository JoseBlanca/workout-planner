// Application shell: top nav + hash-route switch (spec §7).
//
// M2 ships EMPTY placeholder views for every route; the real catalogs, editors and
// run view land in M3+. Components stay thin — routing logic is in `lib/router.ts`.

import type { ReactNode } from "react";
import { assertNever } from "../domain/types.ts";
import { formatRoute, type Route, useRoute } from "../lib/router.ts";

interface NavLink {
  readonly route: Route;
  readonly label: string;
}

const NAV_LINKS: readonly NavLink[] = [
  { route: { kind: "exercises" }, label: "Exercises" },
  { route: { kind: "blocks" }, label: "Blocks" },
  { route: { kind: "workouts" }, label: "Workouts" },
  { route: { kind: "settings" }, label: "Settings" },
];

/** A bare placeholder view; real content arrives in later milestones. */
function Placeholder({ title }: { readonly title: string }): ReactNode {
  return (
    <section>
      <h1>{title}</h1>
    </section>
  );
}

function renderRoute(route: Route): ReactNode {
  switch (route.kind) {
    case "exercises":
      return <Placeholder title="Exercises" />;
    case "exercise-detail":
      return <Placeholder title={`Exercise: ${route.id}`} />;
    case "blocks":
      return <Placeholder title="Blocks" />;
    case "block-detail":
      return <Placeholder title={`Block: ${route.id}`} />;
    case "workouts":
      return <Placeholder title="Workouts" />;
    case "workout-detail":
      return <Placeholder title={`Workout: ${route.id}`} />;
    case "run":
      return <Placeholder title={`Run: ${route.workoutId}`} />;
    case "settings":
      return <Placeholder title="Settings" />;
    default:
      return assertNever(route);
  }
}

export function App(): ReactNode {
  const route = useRoute();
  return (
    <div className="app-shell">
      <header className="app-shell__nav">
        <strong className="app-shell__brand">Workout Planner</strong>
        <nav>
          {NAV_LINKS.map((link) => (
            <a key={link.label} href={formatRoute(link.route)}>
              {link.label}
            </a>
          ))}
        </nav>
      </header>
      <main>{renderRoute(route)}</main>
    </div>
  );
}
