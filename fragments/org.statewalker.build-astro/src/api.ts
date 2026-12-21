// The Astro builder's public contract (statewalker/statewalker-root#859, the projects ADR's
// decisions 11 and 14): an Astro project (`astro.config.*`) built from its sources into what
// Astro's Cloudflare build writes, in the manifest's output folder: `wrangler.json`, one Worker
// module (`server/entry.mjs`: Astro's App, its routes and pages) and `client/` (`public/` and the
// client bundles). By cellb.dev's astro-builder (vendored, `src/vendor/`), with Astro's compiler
// as WebAssembly, which needs a shared memory: in a browser, the page must be cross-origin
// isolated (the application's `hosting.crossOriginIsolated`). Configured by the manifest's entry:
// `builders: [{ "id": "org.statewalker.build-astro", "npm": true }]`.

import { declare } from "@statewalker/core.kernel";
import type { FilesApi } from "@statewalker/webrun-files";

export const ID = "org.statewalker.build-astro";
const { adapter } = declare(ID);

/** A build's failure, as it crosses the instance's RPC: esbuild's messages kept. */
export interface IsolatedFailure {
  message: string;
  errors?: { text: string; location?: { file?: string; line?: number; column?: number } | null }[];
}

/** What a build in the isolate answers: the output (a ZIP) and its routes, or why it failed. */
export type IsolatedBuild =
  | { ok: true; files: Uint8Array; routes: number }
  | { ok: false; error: IsolatedFailure };

/** The fragment's own gateway to its server part (ADR fragment-declaration-api), reached as the
 * runtime (a build is the runtime's own work): the storage its engines keep their state in, and
 * the build in a Worker its host's Worker Loader loads (src/isolate.ts). */
export interface AstroServerApi {
  storage: FilesApi;
  /** Whether the host gives a Worker Loader. */
  isolated(): Promise<boolean>;
  /** Builds the project (its files as a ZIP) in a loaded Worker. */
  build(project: Uint8Array, npm: boolean): Promise<IsolatedBuild>;
}
export const AstroServer = adapter<AstroServerApi>("server");

export interface AstroConfig {
  /** Packages from the npm registry too, after the project's `node_modules` (default true:
   * Astro itself is a package). */
  npm?: boolean;
}

/** The config files that make a project an Astro site. */
export const ASTRO_CONFIGS = [
  "astro.config.mjs",
  "astro.config.js",
  "astro.config.ts",
  "astro.config.mts",
];
