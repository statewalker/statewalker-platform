// Fragments' Durable Object classes (statewalker/statewalker-root#940) on the platform's hosts: a
// test application (tests/fixtures/objects-app) whose fragment declares a class by its module and
// export. CellB on Node runs the application's Worker, which exports the class and binds it, so
// the fragment's command reaches it through `ctx.objects`, and the object's state is its own per
// name; plain Node runs no Worker, never imports the class's module, and the fragment has no
// `ctx.objects`.

import { readFileSync } from "node:fs";
import { objectBindingOf, objectClassOf } from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import { type HostApp, runOnHost } from "../src/hosts/index.js";
import { appBuilder } from "../src/index.js";
import { catalog, objectsApp } from "./fixtures/objects-app/catalog.js";
import { Hit, ID } from "./fixtures/objects-app/fragment.js";

const root = new URL("./fixtures/objects-app/", import.meta.url).pathname;
const builder = appBuilder({ root, catalog, fragmentFolder: () => root });
const app: HostApp = { root, name: "objects-app", catalog, ...builder };
const RT = "alice/objects";

const hits = async (host: "node" | "cellb") => {
  const out: unknown[] = [];
  await runOnHost(app, host, async (run) => {
    await run.api("runtime", RT, "create", { id: RT, owner: "alice", application: objectsApp.id });
    for (const name of ["a", "a", "b"])
      out.push(await run.api("runtime", RT, "run", Hit.id, { name }));
  });
  return out;
};

test("CellB on Node binds a fragment's Durable Object class: ctx.objects reaches it", async () => {
  expect(await hits("cellb")).toEqual([
    { n: 1, own: true },
    { n: 2, own: true },
    { n: 1, own: true },
  ]);
  // the Worker module exports the class under its name, from the declared module
  const generated = readFileSync(`${root}workerd/entry-node.generated.ts`, "utf8");
  expect(generated).toContain(`export { Counter as ${objectClassOf(ID, "COUNTER")} } from "`);
  const config = JSON.parse(readFileSync(`${root}data/cellb-project/wrangler.json`, "utf8"));
  expect(config.durable_objects.bindings).toContainEqual({
    name: objectBindingOf(ID, "COUNTER"),
    class_name: objectClassOf(ID, "COUNTER"),
  });
}, 300_000);

test("plain Node runs no Worker: the fragment has no ctx.objects", async () => {
  expect(await hits("node")).toEqual(["unavailable", "unavailable", "unavailable"]);
}, 120_000);
