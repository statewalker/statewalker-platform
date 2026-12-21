// The template's build (statewalker/statewalker-root#845, gate of #300): the Worker its hosts run,
// for workerd and CellB on Node, and the page with CellB's worker host and the Worker for a tab,
// as scripts/build.ts makes them, so CI checks what `pnpm serve` runs on every host.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { buildCloudflare, buildWeb, buildWorkerd, root } from "../scripts/build.ts";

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

// Validation runs in the runtime, where commands and adapters run (ADR fragment-declaration-api,
// point 9; statewalker/statewalker-root#1005), and in the host's fragment cell, which checks each
// `state.put` of a server part's stored state (statewalker/statewalker-root#1027). A server part's
// own code carries no validator (tests/declaration-guards.test.ts); its Worker on Cloudflare does,
// through the cell. "False boolean schema." is one of @cfworker/json-schema's messages, so it marks
// the validator in a bundle.
test("the runtime's Worker and each fragment's (its cell, for stored state) bundle the validator", {
  timeout: 240_000,
}, async () => {
  const VALIDATOR = "False boolean schema.";
  const { config, folders } = await buildCloudflare("tpl");
  const [runtime, ...fragments] = folders as [string, ...string[]];
  expect(fragments.length).toBe(config.fragments.length);
  expect(fragments.length).toBeGreaterThan(0);
  expect(readFileSync(join(runtime, "index.js"), "utf8")).toContain(VALIDATOR);
  for (const folder of fragments)
    expect(readFileSync(join(folder, "index.js"), "utf8"), folder).toContain(VALIDATOR);
});
