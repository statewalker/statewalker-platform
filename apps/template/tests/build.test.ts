// The template's build (statewalker/statewalker-root#845, gate of #300): the Worker its hosts run,
// for workerd and CellB on Node, and the page with CellB's worker host and the Worker for a tab,
// as scripts/build.ts makes them, so CI checks what `pnpm serve` runs on every host.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type AnyFragment,
  declaredContributions,
  stateDeclarationOf,
} from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import { catalog } from "../catalog.ts";
import { buildCloudflare, buildWeb, buildWorkerd, root } from "../scripts/build.ts";
import { buildCloudflare as buildSchemaApp } from "./standard-schema/build.ts";
import { catalog as schemaCatalog } from "./standard-schema/catalog.ts";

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

// Each schema brings its own checker (ADR fragment-declaration-api, amendment of 2026-12-21
// "Standard Schema is the validation API"; statewalker/statewalker-root#1031): no host and no cell
// installs a validator, so a fragment's Worker carries the checkers its own schemas need (its
// commands' tokens, evaluated there, and its stored state) and no other. The runtime's Worker
// carries the kernel's, for plain-JSON contracts. "False boolean schema." is one of
// @cfworker/json-schema's messages, so it marks the kernel's checker (`s.*`) in a bundle; Valibot's
// `vendor: "valibot"` marks Valibot. The template's hello declares `s.*` only; the Standard Schema
// test application (tests/standard-schema/) has a fragment mixing both and one all Valibot, whose
// Worker carries no @cfworker/json-schema.
const MARKERS: Record<string, RegExp> = {
  statewalker: /False boolean schema\./,
  valibot: /vendor:\s*"valibot"/,
};

/** The vendors of the checkers `fragment`'s own schemas need: its commands' and its stored
 * state's (plain JSON Schema loads none in its Worker: the runtime checks it). */
function vendorsOf(fragment: AnyFragment): Set<string> {
  const vendors = new Set<string>();
  const add = (schema: unknown) => {
    const standard = (schema as { "~standard"?: { vendor?: string } } | undefined)?.["~standard"];
    if (standard?.vendor) vendors.add(standard.vendor);
  };
  for (const c of declaredContributions(fragment) ?? [])
    if (c.kind === "command") {
      add(c.input);
      add(c.output);
      for (const e of Object.values(c.errors ?? {})) add(e);
    }
  for (const schema of Object.values(stateDeclarationOf(fragment.server) ?? {})) {
    add(schema);
    add((schema as { "~map"?: unknown })["~map"]);
  }
  return vendors;
}

test("each fragment's Worker carries the checkers its own schemas need, and no other", {
  timeout: 240_000,
}, async () => {
  const builds = [
    { catalog, build: () => buildCloudflare("tpl") },
    { catalog: schemaCatalog, build: () => buildSchemaApp("std") },
  ];
  const seen = new Set<string>();
  for (const { catalog: c, build } of builds) {
    const { config, folders } = await build();
    const [runtime, ...fragments] = folders as [string, ...string[]];
    expect(fragments.length).toBe(config.fragments.length);
    expect(readFileSync(join(runtime, "index.js"), "utf8")).toMatch(MARKERS.statewalker as RegExp);
    config.fragments.forEach(({ id }, i) => {
      const bundle = readFileSync(join(fragments[i] as string, "index.js"), "utf8");
      const needs = vendorsOf(c.fragments.get(id) as AnyFragment);
      for (const [vendor, marker] of Object.entries(MARKERS)) {
        expect([id, vendor, marker.test(bundle)]).toEqual([id, vendor, needs.has(vendor)]);
        seen.add(`${vendor}:${needs.has(vendor)}`);
      }
    });
  }
  // both checkers seen carried and left out
  expect([...seen].sort()).toEqual([
    "statewalker:false",
    "statewalker:true",
    "valibot:false",
    "valibot:true",
  ]);
});
