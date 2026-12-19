// The site's own modules (lib/), tested in Node: the same modules the pages' cells import, through
// the same aliases as site.json (each package's built dist/), with one difference: sqlite-wasm's
// Node build, as Node is not a browser. Run from the repository root:
//   pnpm exec vitest run --config site/vitest.config.ts
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

const site = import.meta.dirname;
const aliases: Record<string, string> = JSON.parse(
  readFileSync(resolve(site, "site.json"), "utf8"),
).aliases;
const node: Record<string, string> = {
  "@sqlite.org/sqlite-wasm":
    "../packages/core.host.browser/node_modules/@sqlite.org/sqlite-wasm/dist/node.mjs",
};

export default defineConfig({
  root: site,
  // not in site/node_modules: the kit installs site/package.json only when that folder is missing
  cacheDir: resolve(site, ".cache/vitest"),
  resolve: {
    alias: Object.entries({ ...aliases, ...node }).map(([find, to]) => ({
      find: new RegExp(`^${find.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}$`),
      replacement: resolve(site, to),
    })),
  },
  test: { include: ["tests/*.test.ts"], testTimeout: 30_000 },
});
