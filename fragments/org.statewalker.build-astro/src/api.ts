// The Astro builder's public contract (statewalker/statewalker-root#859, the projects ADR's
// decisions 11 and 14): an Astro project (`astro.config.*`) built from its sources into what
// Astro's Cloudflare build writes, in the manifest's output folder: `wrangler.json`, one Worker
// module (`server/entry.mjs`: Astro's App, its routes and pages) and `client/` (`public/` and the
// client bundles). By cellb.dev's astro-builder (vendored, `src/vendor/`), with Astro's compiler
// as WebAssembly, which needs a shared memory: in a browser, the page must be cross-origin
// isolated (the application's `hosting.crossOriginIsolated`). Configured by the manifest's entry:
// `builders: [{ "id": "org.statewalker.build-astro", "npm": true }]`.

import { declare } from "@statewalker/core.sdk";
import type { FilesApi } from "@statewalker/webrun-files";

export const ID = "org.statewalker.build-astro";
const { adapter } = declare(ID);

/** A build's failure, as it crosses the instance's RPC: esbuild's messages kept. */
export interface SiteFailure {
  message: string;
  errors?: { text: string; location?: { file?: string; line?: number; column?: number } | null }[];
}

/** What a build answers: the site's routes and how many files it wrote, or why it failed. */
export type BuiltSite =
  | { ok: true; routes: number; files: number }
  | { ok: false; error: SiteFailure };

/** Where a host builds a site: in a Worker its Worker Loader loads (`isolate`), in the server
 * part's own realm (`here`), or nowhere: it trusts no project's code (`untrusted`), or evaluates
 * none (`inert`). */
export type Place = "isolate" | "here" | "untrusted" | "inert";

/** Where and how a site is built. */
export interface SiteBuild {
  place(): Promise<Place>;
  /** Builds the project's `files` into its `output` folder, the project's `outputPath`; `npm`:
   * packages from the npm registry too, after the project's `node_modules`. */
  build(files: FilesApi, output: FilesApi, outputPath: string, npm: boolean): Promise<BuiltSite>;
}

/** The server part's own methods, beside its builder's state (`stateServer`). */
export interface AstroServerMethods {
  place(): Promise<Place>;
  /** As `SiteBuild`'s, the two folders by the tokens they are lent under. */
  build(files: string, output: string, outputPath: string, npm: boolean): Promise<BuiltSite>;
}

/** The fragment's own gateway to its server part (ADR fragment-declaration-api), reached as the
 * runtime (a build is the runtime's own work): the storage its engines keep their state in, and
 * the site's build. */
export interface AstroServerApi extends SiteBuild {
  storage: FilesApi;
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
