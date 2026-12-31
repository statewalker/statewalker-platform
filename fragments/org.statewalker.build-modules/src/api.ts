// The client modules builder's public contract (statewalker/statewalker-root#859, the projects
// ADR's decision 11): each TypeScript, JSX or JavaScript source of a project transformed on its
// own by webrun-modules into an ES module a browser loads, and every other file copied, into the
// manifest's output folder, path for path. Configured by the manifest's entry for it:
// `builders: [{ "id": "org.statewalker.build-modules", "cdn": "https://esm.sh/" }]`.

import { declare } from "@statewalker/core.sdk";
import type { Problem } from "@statewalker/fragment.build/api";
import type { FilesApi } from "@statewalker/webrun-files";

export const ID = "org.statewalker.build-modules";
const { adapter } = declare(ID);

export interface TransformOptions {
  /** JSX for production, or development. */
  production: boolean;
  /** Where a package's import goes; `false` leaves it bare. */
  cdn: string | false;
  /** The versions package.json asks for, by package (`react` → `^19.0.0`). */
  versions?: Record<string, string>;
}

/** A module transformed, or the problem that kept it from being. */
export interface Transformed {
  code?: string;
  problem?: Problem;
}

/** Transforms the module `path`, whose source is `source`. */
export type Transform = (
  path: string,
  source: string,
  options: TransformOptions,
) => Promise<Transformed>;

/** A stylesheet that starts from Tailwind (`@import "tailwindcss"`). */
export interface StyleSource {
  path: string;
  source: string;
  /** The project's stylesheets that it imports, by their paths in it. */
  imports: Record<string, string>;
  /** What the page's sources hold that could be a class. */
  classes: string[];
}

/** The server part's own methods, beside its builder's state (`stateServer`). */
export interface ModulesServerApi {
  transform: Transform;
  /** The stylesheet with the rules of the classes in use, or why it can't be made. */
  style(sheet: StyleSource): Promise<Transformed>;
}

/** The fragment's own gateway to its server part (ADR fragment-declaration-api), reached as the
 * runtime (a build is the runtime's own work): the storage its builder's engines keep their state
 * in, its instance's, and what transforms a module. */
export interface BuilderState extends ModulesServerApi {
  storage: FilesApi;
}
export const State = adapter<BuilderState>("state");

/** The manifest's entry for this builder (every field optional). */
export interface ModulesConfig {
  /** The folder of the pages, a path in the project: what it holds is built at the root of the output
   * folder, and nothing else of the project (default: the whole project). */
  root?: string;
  /** Where a package's import goes (`react` → `<cdn>react`); `false` leaves it bare, for an
   * import map (default `https://esm.sh/`). */
  cdn?: string | false;
  /** JSX for production (`jsx()` of react/jsx-runtime) or development (default true). */
  production?: boolean;
  /** Whether each module gets a source map beside it (`main.js.map`, its source inside), so that a
   * browser's debugger and the preview's console show the sources (default: unless `production`). */
  sourcemap?: boolean;
  /** The files and folders the page is made of (`["index.html", "src"]`), where the project holds
   * others beside it, as the scripts behind the page (default: every file). */
  include?: string[];
}

export const DEFAULT_CDN = "https://esm.sh/";

/** The sources it transforms: what becomes `<path>.js`. */
export const MODULE_EXTENSIONS = [".ts", ".tsx", ".mts", ".jsx", ".js", ".mjs"];
