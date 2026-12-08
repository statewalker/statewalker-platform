// The app a script builds or launches: the folder `STATEWALKER_APP_ROOT` names, else the current
// directory (`pnpm run build` and `app-shell launch` run in the app's folder). Each app's
// vitest.config sets the variable for its tests (statewalker/statewalker-root#623).
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

/** The app's folder. */
export const APP_ROOT = resolve(process.env.STATEWALKER_APP_ROOT ?? process.cwd());

if (!existsSync(join(APP_ROOT, "application.json")))
  throw new Error(
    `${APP_ROOT} holds no application.json: run app-shell in an app's folder, or set STATEWALKER_APP_ROOT`,
  );

/** The workspace root above the app (pnpm-workspace.yaml), else the app's parent. */
function workspaceRoot(from) {
  for (let dir = from; ; dir = dirname(dir)) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
    if (dirname(dir) === dir) return dirname(from);
  }
}

/** The app as its messages name it: its folder from the repository root (`apps/notes`). */
export const APP_NAME = relative(workspaceRoot(APP_ROOT), APP_ROOT);

/** The app's package name (`@statewalker/notes.app`). */
export const APP_PACKAGE = JSON.parse(readFileSync(resolve(APP_ROOT, "package.json"), "utf8")).name;
