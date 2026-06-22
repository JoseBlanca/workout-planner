// Application shell: top nav + hash-route switch (spec §7).
//
// M2 ships EMPTY placeholder views for every route; the real catalogs, editors and
// run view land in M3+. Components stay thin — routing logic is in `lib/router.ts`.

import type { ReactNode } from "react";
import { assertNever } from "../domain/types.ts";
import { formatRoute, type Route, useRoute } from "../lib/router.ts";
import { BlockCatalog } from "./BlockCatalog.tsx";
import { BlockEditor } from "./BlockEditor.tsx";
import { ExerciseCatalog } from "./ExerciseCatalog.tsx";
import { ExerciseEditor } from "./ExerciseEditor.tsx";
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
      // M6: the run view. Until then "Start run" navigates here to a placeholder.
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
