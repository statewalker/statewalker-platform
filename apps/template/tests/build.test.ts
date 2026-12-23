// The template's build (statewalker/statewalker-root#845, gate of #300): the Worker its hosts run,
// for workerd and CellB on Node, and the page with CellB's worker host and the Worker for a tab,
// as scripts/build.ts makes them, so CI checks what `pnpm serve` runs on every host.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { AnyFragment } from "@statewalker/core.sdk";
import { checkersIn, schemaVendorsOf } from "@statewalker/devkit.app.node";
import { expect, test } from "vitest";
import { catalog } from "../catalog.ts";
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
  // a build for a deployment has no development sign-in, whatever its settings say
  // (statewalker/statewalker-platform#242); it has the sign-in by a person's key
  for (const file of ["workerd/worker.js", "workerd/worker-node.js"]) {
    const built = readFileSync(join(root, file), "utf8");
    expect(built, file).not.toContain("dev-login");
    expect(built, file).toContain("/auth/sign-in");
  }
  // the page's styles carry the shadcn tokens the renderer draws with
  expect(readFileSync(join(root, "web/build/app.css"), "utf8")).toContain("--background");
});

// Each schema brings its own checker (ADR fragment-declaration-api, amendment of 2026-12-21
// "Standard Schema is the validation API"; statewalker/statewalker-root#1031): no host and no cell
// installs a validator, so a fragment's Worker carries the checkers its own schemas need and no
// other (devkit's `schemaVendorsOf`, `checkersIn`). hello declares `s.*` only, so its Worker
// carries @cfworker/json-schema and not Valibot; the runtime's Worker carries core.sdk's, for
// plain-JSON contracts. A fragment all in Valibot, whose Worker carries no @cfworker/json-schema,
// is the devkit's tests/standard-schema/.
test("each fragment's Worker carries the checkers its own schemas need, and no other", {
  timeout: 240_000,
}, async () => {
  const { config, folders } = await buildCloudflare("tpl");
  expect(readFileSync(join(folders[0] as string, "index.js"), "utf8")).not.toContain("dev-login");
  const [runtime, ...fragments] = folders as [string, ...string[]];
  expect(fragments.length).toBe(config.fragments.length);
  expect(fragments.length).toBeGreaterThan(0);
  expect(checkersIn(readFileSync(join(runtime, "index.js"), "utf8")).has("statewalker")).toBe(true);
  config.fragments.forEach(({ id }, i) => {
    const needs = schemaVendorsOf(catalog.fragments.get(id) as AnyFragment);
    expect(needs.size, id).toBeGreaterThan(0);
    const carried = checkersIn(readFileSync(join(fragments[i] as string, "index.js"), "utf8"));
    expect([id, [...carried].sort()]).toEqual([id, [...needs].sort()]);
  });
});
