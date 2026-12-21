// The Standard Schema test application (statewalker/statewalker-root#1031): its scenario
// (scenario.ts) on the in-process host, every call through the edge, as on the Worker hosts
// (run.ts runs it on workerd and Cloudflare); and its Cloudflare build, where each fragment's
// Worker carries the checkers its own schemas need and no other: the mixed fragment both, the one
// all in Valibot no @cfworker/json-schema, since no host or cell installs a validator.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { localHost } from "@statewalker/core.host.node";
import type { AnyFragment } from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import { checkersIn, schemaVendorsOf } from "../../src/build.js";
import { devLogin, viaFetch } from "../../src/hosts/index.js";
import { buildCloudflare } from "./build.ts";
import { catalog } from "./catalog.ts";
import { standardSchemaScenario } from "./scenario.ts";

test("Valibot and s.* schemas, for commands and stored state, in process", async () => {
  const h = localHost(catalog);
  await standardSchemaScenario(
    { api: viaFetch(h.fetch, devLogin(h.fetch)), restart: async () => h.sleep() },
    () => {},
  );
  await h.close();
}, 60_000);

test("each fragment's Worker carries the checkers its own schemas need, and no other", {
  timeout: 240_000,
}, async () => {
  const { config, folders } = await buildCloudflare("std");
  const [runtime, ...fragments] = folders as [string, ...string[]];
  expect(config.fragments.map((f) => f.id)).toEqual([
    "org.example.standard-schema",
    "org.example.valibot-only",
  ]);
  expect(checkersIn(readFileSync(join(runtime, "index.js"), "utf8")).has("statewalker")).toBe(true);
  const carried = config.fragments.map(({ id }, i) => {
    const needs = [...schemaVendorsOf(catalog.fragments.get(id) as AnyFragment)].sort();
    const has = [...checkersIn(readFileSync(join(fragments[i] as string, "index.js"), "utf8"))];
    expect([id, has.sort()]).toEqual([id, needs]);
    return [id, needs];
  });
  expect(carried).toEqual([
    ["org.example.standard-schema", ["statewalker", "valibot"]],
    ["org.example.valibot-only", ["valibot"]],
  ]);
});
