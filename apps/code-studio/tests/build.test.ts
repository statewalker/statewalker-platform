// The code studio's build (as the template's, statewalker/statewalker-root#845): the Worker its hosts run,
// for workerd and CellB on Node, and the page with CellB's worker host and the Worker for a tab,
// as scripts/build.ts makes them, so CI checks what `pnpm serve` and the hosts run.

import { existsSync, readFileSync, statSync } from "node:fs";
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
    // what a tab's builds and language service fetch beside the worker
    "web/build/esbuild.wasm",
    "web/build/typescript/lib.es2022.full.d.ts",
    "web/build/typescript/lib.dom.d.ts",
  ])
    expect(existsSync(join(root, file)), file).toBe(true);
  // the Worker exports the Durable Object classes wrangler.jsonc binds
  const worker = readFileSync(join(root, "workerd/worker-node.js"), "utf8");
  for (const name of ["AppRuntimeDO", "FragmentDO", "ProfileDO", "ArchiveStoreDO", "AddressesDO"])
    expect(worker).toContain(name);
  // the app runtime's code, which it loads by itself, holds no server part: TypeScript is one's
  expect(statSync(join(root, "workerd/runtime-release.json")).size).toBeLessThan(8_000_000);
  // what an installed fragment's own views import of the page
  expect(existsSync(join(root, "web/build/shared.json"))).toBe(true);
  // the page's styles carry the shadcn tokens the renderer draws with
  expect(readFileSync(join(root, "web/build/app.css"), "utf8")).toContain("--background");
});
