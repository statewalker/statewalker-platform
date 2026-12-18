// The search fragment on its test application (statewalker/statewalker-root#862), through its
// commands as every caller runs them: one index per project, fed by the change stream, kept in the
// instance across the runtime's sleep, and filtered per caller, agents included.

import { Delete, MoveTo, WriteFile } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import { GetBlock, Reindex, Search, Status } from "../src/api.js";
import { type Json, start } from "./app.js";

async function seeded() {
  const app = await start();
  const write = (uri: string, text: string) => app.ok(app.alice, WriteFile, { uri, text });
  await write(
    "resource://notes/guide/setup.md",
    "# Install\nRun the installer, then restart.\n\n# Vector index\nThe vector index persists embeddings to disk.\n",
  );
  await write(
    "resource://notes/guide/faq/sky.txt",
    "Why is the sky blue?\n\nBecause of Rayleigh scattering.",
  );
  await write("resource://notes/src/main.ts", "export function rayleighScatter() { return 42; }\n");
  await write("resource://notes/.hidden/secret.md", "# Rayleigh in a dot folder");
  await write("resource://notes/photo.png", "Rayleigh");
  // a project inside the mount: a folder with `.project/manifest.json`
  await write("resource://notes/site/.project/manifest.json", JSON.stringify({ name: "site" }));
  await write("resource://notes/site/index.md", "# Home\nRayleigh scattering on the home page.");
  return { ...app, write };
}

const uris = (results: Json[]) => results.map((r) => r.uri).sort();

test("a search finds the blocks of the projects' text files, with their lines and snippets", async () => {
  const { ok, alice } = await seeded();
  const { results } = await ok(alice, Search, { query: "vector index" });
  expect(results[0]).toMatchObject({
    uri: "resource://notes/guide/setup.md",
    project: "resource://notes",
    path: "guide/setup.md",
    key: "vector-index",
    title: "Vector index",
    startLine: 4,
    endLine: 6,
  });
  expect(results[0].snippet).toContain("persists embeddings");
  expect(results[0].text).toBeUndefined();
  // text files, code among them; nothing in dot folders, nothing that is not text
  const rayleigh = await ok(alice, Search, { query: "rayleigh" });
  expect(uris(rayleigh.results)).toEqual([
    "resource://notes/guide/faq/sky.txt",
    "resource://notes/site/index.md",
  ]);
  const code = await ok(alice, Search, { query: "rayleighScatter" });
  expect(uris(code.results)).toEqual(["resource://notes/src/main.ts"]);
  // under a folder, by extension, with the text
  const under = await ok(alice, Search, { query: "rayleigh", under: "resource://notes/guide" });
  expect(uris(under.results)).toEqual(["resource://notes/guide/faq/sky.txt"]);
  const md = await ok(alice, Search, { query: "rayleigh", extensions: ["md"] });
  expect(uris(md.results)).toEqual(["resource://notes/site/index.md"]);
  const withText = await ok(alice, Search, { query: "restart", text: true });
  expect(withText.results[0].text).toBe("Run the installer, then restart.");
  expect((await ok(alice, Search, { query: "kubernetes" })).results).toEqual([]);
});

test("one index per project: a project's files are in its own index, not its mount's", async () => {
  const { ok, alice } = await seeded();
  await ok(alice, Search, { query: "anything" });
  const { indexes } = await ok(alice, Status, {});
  expect(indexes.map((i: Json) => [i.project, i.documents])).toEqual([
    ["resource://notes", 3],
    ["resource://notes/site", 1],
  ]);
  const site = await ok(alice, Search, { query: "rayleigh", under: "resource://notes/site" });
  expect(site.results.map((r: Json) => [r.project, r.path])).toEqual([
    ["resource://notes/site", "index.md"],
  ]);
});

test("the indexes follow the change stream and are kept across the runtime's sleep", async () => {
  const { h, ok, alice, write } = await seeded();
  const first = await ok(alice, Reindex, {});
  expect(first.indexes[0]).toMatchObject({ project: "resource://notes", added: 3 });
  expect((await ok(alice, Reindex, {})).indexes[0]).toMatchObject({
    added: 0,
    updated: 0,
    removed: 0,
  });
  const before = (await ok(alice, Status, {})).indexes[0].indexed;
  // written, deleted and moved inside the runtime: the stream reports it, no scan is needed
  await write("resource://notes/guide/setup.md", "# Install\nUse the package manager.\n");
  await ok(alice, Delete, { uri: "resource://notes/guide/faq/sky.txt", confirm: false });
  await ok(alice, MoveTo, {
    from: ["resource://notes/src"],
    to: "resource://notes/guide",
    onClash: "skip",
  });
  expect((await ok(alice, Search, { query: "package manager" })).results[0]).toMatchObject({
    path: "guide/setup.md",
    key: "install",
  });
  expect((await ok(alice, Search, { query: "vector" })).results).toEqual([]);
  expect(uris((await ok(alice, Search, { query: "rayleigh" })).results)).toEqual([
    "resource://notes/site/index.md",
  ]);
  expect(uris((await ok(alice, Search, { query: "rayleighScatter" })).results)).toEqual([
    "resource://notes/guide/src/main.ts",
  ]);
  expect((await ok(alice, Status, {})).indexes[0].indexed).toBe(before);
  // the index is in the instance's storage: after a sleep it answers, and is only compared
  h.sleep();
  expect((await ok(alice, Status, {})).indexes[0]).toMatchObject({ documents: 2 });
  expect((await ok(alice, Reindex, {})).indexes[0]).toMatchObject({
    added: 0,
    updated: 0,
    removed: 0,
  });
});

test("a search never answers what the caller may not see: viewers, hidden folders, agents", async () => {
  const { ok, run, owner, alice, bob, agent, write } = await seeded();
  await write("resource://notes/guide/private/plan.md", "# Plan\nSecret plan.");
  await write("resource://notes/guide/open.md", "# Plan\nOpen plan.");
  await write("resource://notes/secret/plan.md", "# Plan\nHidden plan.");
  await write("resource://notes/guide/agents-not.md", "# Plan\nNot for agents.");
  await owner("setRules", [
    { path: "resource://notes/guide/private", mode: "hidden", role: "viewer" },
    { path: "resource://notes/secret", mode: "hidden", role: "viewer" },
    { path: "resource://notes/guide/agents-not.md", mode: "hidden", agent: true },
  ]);
  const plans = (r: Json) => uris(r.results);
  expect(plans(await ok(alice, Search, { query: "plan" }))).toEqual([
    "resource://notes/guide/agents-not.md",
    "resource://notes/guide/open.md",
    "resource://notes/guide/private/plan.md",
    "resource://notes/secret/plan.md",
  ]);
  // bob, a viewer, gets only what he may read, even with a limit the hidden ones would fill
  expect(plans(await ok(bob, Search, { query: "plan" }))).toEqual([
    "resource://notes/guide/agents-not.md",
    "resource://notes/guide/open.md",
  ]);
  expect(plans(await ok(bob, Search, { query: "secret hidden plan", limit: 1 }))).toHaveLength(1);
  expect((await ok(bob, Search, { query: "secret hidden" })).results).toEqual([]);
  // a folder hidden from him is nothing to search at
  const hidden = await run(bob, Search, { query: "plan", under: "resource://notes/secret" });
  expect(hidden.status).not.toBe(200);
  expect(hidden.value).toBeUndefined();
  expect(
    (await run(bob, GetBlock, { uri: "resource://notes/secret/plan.md" })).value?.block,
  ).toBeUndefined();
  expect(
    (await run(bob, GetBlock, { uri: "resource://notes/guide/open.md" })).value?.block,
  ).toMatchObject({ title: "Plan" });
  // alice's agent never gets more than alice, and not what a rule hides from agents
  expect(plans(await ok(agent, Search, { query: "plan" }))).toEqual([
    "resource://notes/guide/open.md",
    "resource://notes/guide/private/plan.md",
    "resource://notes/secret/plan.md",
  ]);
  // bob's search did not shrink the index
  expect(plans(await ok(alice, Search, { query: "plan" }))).toHaveLength(4);
  // a block's text, as its caller may read it
  const block = await ok(alice, GetBlock, {
    uri: "resource://notes/guide/setup.md",
    key: "vector-index",
  });
  expect(block.block).toMatchObject({ title: "Vector index", startLine: 4 });
  expect(block.block.text).toContain("persists embeddings");
});

test("search and status are agents' and MCP's reads; reindex is not exposed", async () => {
  const { owner } = await seeded();
  const tools = ((await owner("tools")) as { name: string }[]).map((t) => t.name);
  expect(tools).toEqual(
    expect.arrayContaining(["org_statewalker_search__search", "org_statewalker_search__status"]),
  );
  expect(tools).not.toContain("org_statewalker_search__reindex");
});

test("an empty query is refused", async () => {
  const { run, alice } = await seeded();
  expect((await run(alice, Search, { query: "  " })).error).toMatch(/nothing to look for/i);
});
