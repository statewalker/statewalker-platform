// The Astro builder's public contract (statewalker/statewalker-root#859, the projects ADR's
// decisions 11 and 14): an Astro project (`astro.config.*`) built from its sources into what
// Astro's Cloudflare build writes, in the manifest's output folder: `wrangler.json`, one Worker
// module (`server/entry.mjs`: Astro's App, its routes and pages) and `client/` (`public/` and the
// client bundles). By cellb.dev's astro-builder (vendored, `src/vendor/`), with Astro's compiler
// as WebAssembly, which needs a shared memory: in a browser, the page must be cross-origin
// isolated (the application's `hosting.crossOriginIsolated`). Configured by the manifest's entry:
// `builders: [{ "id": "org.statewalker.build-astro", "npm": true }]`.

export const ID = "org.statewalker.build-astro";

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
