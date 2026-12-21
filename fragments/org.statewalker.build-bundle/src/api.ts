// The server bundle builder's public contract (statewalker/statewalker-root#859, the projects
// ADR's decision 11): a project's entry module bundled with everything it imports into one
// module in the manifest's output folder, by webrun-bundler on esbuild-wasm (no native binary:
// it runs on every host). Configured by the manifest's entry for it:
// `builders: [{ "id": "org.statewalker.build-bundle", "entry": "src/worker.ts", … }]`.

import { declare } from "@statewalker/core.kernel";
import type { FilesApi } from "@statewalker/webrun-files";

export const ID = "org.statewalker.build-bundle";
const { adapter } = declare(ID);

/** The fragment's own gateway to its server part (ADR fragment-declaration-api): the storage its
 * builder's engines keep their state in, its instance's, reached as the runtime (a build is the
 * runtime's own work). */
export interface BuilderState {
  storage: FilesApi;
}
export const State = adapter<BuilderState>("state");

/** The manifest's entry for this builder (every field optional). */
export interface BundleConfig {
  /** The entry module, a path in the project; the first of `DEFAULT_ENTRIES` that exists. */
  entry?: string;
  /** The bundle's path in the output folder (default: the entry's name with `.js`). */
  out?: string;
  /** `exports` conditions besides `import` and `default` (default: workerd, worker, browser). */
  conditions?: string[];
  /** Specifiers left to the runtime ("x:*" a prefix; default: `cloudflare:*`, `node:*`). */
  external?: string[];
  minify?: boolean;
  /** Packages from the npm registry too, beside the project's `node_modules` (default false). */
  npm?: boolean;
  /** esbuild's platform (default `neutral`). */
  platform?: "browser" | "node" | "neutral";
}

export const DEFAULT_ENTRIES = [
  "src/worker.ts",
  "src/server.ts",
  "src/index.ts",
  "worker.ts",
  "server.ts",
  "index.ts",
];
