// Application shell: top nav + hash-route switch (spec §7).
//
// M2 ships EMPTY placeholder views for every route; the real catalogs, editors and
// run view land in M3+. Components stay thin — routing logic is in `lib/router.ts`.

import { type ReactNode, useEffect } from "react";
import { assertNever } from "../domain/types.ts";
import { formatRoute, type Route, useRoute } from "../lib/router.ts";
import { BlockCatalog } from "./BlockCatalog.tsx";
import { BlockEditor } from "./BlockEditor.tsx";
import { ExerciseCatalog } from "./ExerciseCatalog.tsx";
import { ExerciseEditor } from "./ExerciseEditor.tsx";
import { RunView } from "./RunView.tsx";
import { Settings } from "./Settings.tsx";
import { WorkoutCatalog } from "./WorkoutCatalog.tsx";
import { WorkoutEditor } from "./WorkoutEditor.tsx";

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

/** A human page title for the route (used for `document.title`, a real a11y win). */
function titleForRoute(route: Route): string {
  switch (route.kind) {
    case "exercises":
    case "exercise-detail":
      return "Exercises";
    case "blocks":
    case "block-detail":
      return "Blocks";
    case "workouts":
    case "workout-detail":
      return "Workouts";
    case "run":
      return "Run";
    case "settings":
      return "Settings";
    default:
      return assertNever(route);
  }
}

/** The top-level section a route belongs to (so the nav can mark the current tab). */
function sectionOfRoute(route: Route): Route["kind"] {
  switch (route.kind) {
    case "exercise-detail":
      return "exercises";
    case "block-detail":
      return "blocks";
    case "workout-detail":
    case "run":
      return "workouts";
    default:
      return route.kind;
  }
}

function renderRoute(route: Route): ReactNode {
  switch (route.kind) {
    case "exercises":
      // M3: the real exercise catalog. Other catalogs land in M4/M5.
      return <ExerciseCatalog />;
    case "exercise-detail":
      // M3: detail + create/edit editor. The reserved id "new" (see
      // ExerciseCatalog.NEW_EXERCISE_ID) opens the editor in create mode;
      // device ids are UUIDs, so they never collide with "new".
      return <ExerciseEditor id={route.id} />;
    case "blocks":
      // M4: the real block catalog.
      return <BlockCatalog />;
    case "block-detail":
      // M4: block detail + create/edit editor. The reserved id "new" (see
      // BlockCatalog.NEW_BLOCK_ID) opens create mode; device ids are UUIDs.
      return <BlockEditor id={route.id} />;
    case "workouts":
      // M5: the real workout catalog.
      return <WorkoutCatalog />;
    case "workout-detail":
      // M5: workout detail + create/edit editor. The reserved id "new" (see
      // WorkoutCatalog.NEW_WORKOUT_ID) opens create mode; device ids are UUIDs.
      return <WorkoutEditor id={route.id} />;
    case "run":
      // M6: the run view (spec §7.5).
      return <RunView workoutId={route.workoutId} />;
    case "settings":
      // M7: export / import / clear + version (spec §7.6).
      return <Settings />;
    default:
      return assertNever(route);
  }
}

export function App(): ReactNode {
  const route = useRoute();

  // Keep the document title in sync with the route — a meaningful title is a real,
  // common a11y win (screen-reader/tab/history orientation).
  useEffect(() => {
    document.title = `${titleForRoute(route)} · Workout Planner`;
  }, [route]);

  const section = sectionOfRoute(route);

  return (
    <div className="app-shell">
      <header className="app-shell__nav">
        <a className="app-shell__brand" href={formatRoute({ kind: "exercises" })}>
          Workout Planner
        </a>
        <nav aria-label="Primary">
          {NAV_LINKS.map((link) => {
            const current = link.route.kind === section;
            return (
              <a
                key={link.label}
                href={formatRoute(link.route)}
                aria-current={current ? "page" : undefined}
                className={
                  current
                    ? "app-shell__nav-link app-shell__nav-link--current"
                    : "app-shell__nav-link"
                }
              >
                {link.label}
              </a>
            );
          })}
        </nav>
      </header>
      <main>{renderRoute(route)}</main>
    </div>
  );
}
