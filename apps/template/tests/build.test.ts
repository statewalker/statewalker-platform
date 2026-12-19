// The template's build (statewalker/statewalker-root#845, gate of #300): the Worker its hosts run,
// for workerd and CellB on Node, and the page with CellB's worker host and the Worker for a tab,
// as scripts/build.ts makes them, so CI checks what `pnpm serve` runs on every host.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { buildWeb, buildWorkerd, root } from "../scripts/build.ts";

test("builds the Worker for each host and the page", { timeout: 240_000 }, async () => {
  await buildWorkerd();
  await buildWeb();
  for (const file of [
    "workerd/worker.js",
    "workerd/worker-node.js",
    "web/build/app.js",
    "web/build/app.css",
    "web/build/cellb-host.js",
    "web/build/worker.js",
    "web/build/sqlite3.wasm",
    // the page's own assets (web/assets/: the brand's logo and favicon, statewalker-root#915)
    "web/build/assets/logo.svg",
    "web/build/assets/logo-dark.svg",
    "web/build/assets/favicon.svg",
  ])
    expect(existsSync(join(root, file)), file).toBe(true);
  // the Worker exports the three Durable Object classes wrangler.jsonc binds
  const worker = readFileSync(join(root, "workerd/worker-node.js"), "utf8");
  for (const name of ["AppRuntimeDO", "FragmentDO", "ProfileDO"]) expect(worker).toContain(name);
  // the page's styles carry the shadcn tokens the renderer draws with
  expect(readFileSync(join(root, "web/build/app.css"), "utf8")).toContain("--background");
});
