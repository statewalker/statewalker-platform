// PROTOTYPE: the adapter rules the scenario does not show, plus the scenario on the in-process host.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { catalog } from "../app/catalog.js";
import { scenario } from "../scenario.mjs";
import { Registry } from "../src/adapters.js";
import "../src/hosts/node.js";
import { localHost } from "../src/local.js";
import { parseUri, Workspace } from "../src/workspace.js";

const workspace = () => new Workspace({ id: "t/w", registry: new Registry(), projects: ["p"] });

test("priority, MIME condition, and a provider declining with undefined", () => {
  const ws = workspace();
  const md = ws.resolve("resource://p/a.md");
  ws.registry.add({ id: "x/render", level: "resource", source: "a", create: () => "plain" });
  ws.registry.add({
    id: "x/render",
    level: "resource",
    source: "b",
    priority: 10,
    mime: ["text/markdown"],
    create: () => "fancy",
  });
  ws.registry.add({
    id: "x/render",
    level: "resource",
    source: "c",
    priority: 20,
    create: () => undefined,
  });
  assert.equal(md.get("x/render"), "fancy");
  assert.equal(ws.resolve("resource://p/a.txt").get("x/render"), "plain");
});

test("lookup walks up resource -> project -> workspace; a closer provider wins", () => {
  const ws = workspace();
  ws.registry.add({ id: "x/locale", level: "workspace", source: "rt", create: () => "en" });
  const r = ws.resolve("resource://p/a.md");
  assert.equal(r.get("x/locale"), "en");
  ws.registry.add({
    id: "x/locale",
    level: "project",
    source: "rt",
    create: (p) => `fr for ${p.name}`,
  });
  assert.equal(r.get("x/locale"), "fr for p", "the registry changed: the cached answer is dropped");
});

test("adapters are cached per handle until the registry changes", () => {
  const ws = workspace();
  let made = 0;
  const off = ws.registry.add({
    id: "x/obj",
    level: "resource",
    source: "a",
    create: () => ({ n: ++made }),
  });
  const r = ws.resolve("resource://p/a.md");
  assert.equal(r.get("x/obj"), r.get("x/obj"));
  off();
  assert.equal(r.get("x/obj"), undefined);
  assert.equal(made, 1);
});

test("memo recomputes after the resource changes", () => {
  const r = workspace().resolve("resource://p/a.md");
  let n = 0;
  assert.equal(
    r.memo("k", () => ++n),
    1,
  );
  assert.equal(
    r.memo("k", () => ++n),
    1,
  );
  r.changed();
  assert.equal(
    r.memo("k", () => ++n),
    2,
  );
});

test("URI forms", () => {
  assert.deepEqual(parseUri("workspace://alice/notes"), { kind: "workspace", id: "alice/notes" });
  assert.deepEqual(parseUri("resource+thumb://photos/a/b.png?w=64"), {
    kind: "view",
    project: "photos",
    path: "a/b.png",
    view: "thumb",
    params: { w: "64" },
  });
  assert.equal(
    workspace().resolve("resource://p/x.png").view("thumb", { w: 64 }).uri,
    "resource+thumb://p/x.png?w=64",
  );
});

test("the scenario, in process", async () => {
  const h = localHost(catalog);
  const api = async (...a) => JSON.parse(JSON.stringify((await h.api(...a)) ?? null)) ?? undefined;
  const dir = mkdtempSync(`${tmpdir()}/platform-model-`);
  const mounts = [
    { backend: "node", root: dir, onDisk: async (path) => readFileSync(`${dir}/${path}`, "utf8") },
  ];
  await scenario({ api, restart: async () => h.sleep(), mounts, log: () => {} });
});
