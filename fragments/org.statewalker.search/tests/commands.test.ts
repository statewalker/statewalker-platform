// The search for commands: found by their titles, ids, descriptions, categories, tags and keywords, by words, by
// parts of words, by meaning and by a regular expression; each caller finds only what they may ask
// for; the index follows the commands the runtime has.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testHost } from "@statewalker/core.host.node/testing";
import { command, defineFragment } from "@statewalker/core.sdk";
import { declare, s } from "@statewalker/core.sdk/schema";
import { afterEach, expect, test } from "vitest";
import { FindCommands } from "../src/api.js";
import { refusedPattern } from "../src/patterns.js";
import { catalog, type Json, RT, start } from "./app.js";
import { shipModel } from "./model.js";

let app: Awaited<ReturnType<typeof start>>;
afterEach(() => app?.h.close());

const ids = (found: Json): string[] => found.commands.map((c: Json) => c.id);

// ---- a fragment installed while the runtime runs ------------------------------------------------
const GARAGE = "org.example.garage";
const { command: declared } = declare(GARAGE);
const Park = declared("park", {
  title: "Park",
  description: "Puts the automobile away for the night.",
  categories: ["Garage"],
  tags: ["garage.places"],
  keywords: ["wheels"],
  access: "read",
  expose: ["agent"],
  input: { place: s.string() },
  output: s.object({}),
});
// no labels at all: they are optional
const Wash = declared("wash", { title: "Wash", access: "admin", input: {}, output: s.object({}) });
const garage = defineFragment({
  id: GARAGE,
  contributes: [command(Park, async () => ({})), command(Wash, async () => ({}))],
});
catalog.fragments.set(GARAGE, garage as never);

test("a command is found by its words, the best first, with what it takes to call it", async () => {
  app = await start();
  const found = await app.ok(app.agent, FindCommands, { query: "rename a file" });
  expect(found.commands[0]).toMatchObject({
    id: "system.files/rename",
    title: "Rename…",
    categories: ["Files"],
    access: "write",
    by: ["words", "parts"].slice(0, found.commands[0].by.length),
  });
  expect(found.commands[0].description).toMatch(/another name/);
  expect(found.commands[0].input).toMatchObject({ type: "object" });
  expect(found.commands).toHaveLength(10);
  expect(found.more).toBeGreaterThan(0);
  // by a keyword, and by a part of a word
  expect(ids(await app.ok(app.agent, FindCommands, { query: "relocate" }))[0]).toMatch(
    /^system\.files\/move/,
  );
  expect((await app.ok(app.agent, FindCommands, { query: "uplicat" })).commands[0]).toMatchObject({
    id: "system.files/duplicate",
    by: ["parts"],
  });
});

test("by a category and by tags; with nothing asked for, the categories", async () => {
  app = await start();
  const { commands, categories } = await app.ok(app.agent, FindCommands);
  expect(commands).toEqual([]);
  expect(categories.map((c: Json) => c.name)).toEqual(["Development", "Files", "Workspace"]);
  const builds = await app.ok(app.agent, FindCommands, { category: "development" });
  expect(ids(builds)).toEqual(expect.arrayContaining(["org.statewalker.build/build"]));
  expect(builds.commands).toHaveLength(categories[0].commands);
  expect(ids(await app.ok(app.agent, FindCommands, { tags: ["files.write.content"] }))).toEqual([
    "system.files/write",
    "system.files/edit",
    "system.files/edit-document",
    "system.files/new-document",
  ]);
  // a group holds those under it
  const under = categories[1].tags.filter((t: string) => t.startsWith("files."));
  expect(under).toEqual([
    "files.read.content",
    "files.read.info",
    "files.write.content",
    "files.write.organize",
  ]);
  const files = await app.ok(app.agent, FindCommands, { tags: ["files"], limit: 50 });
  const each = await Promise.all(
    under.map((t: string) => app.ok(app.agent, FindCommands, { tags: [t], limit: 50 })),
  );
  expect(ids(files).sort()).toEqual(each.flatMap(ids).sort());
});

test("a pattern that could take long is refused, with why", async () => {
  app = await start();
  const found = await app.ok(app.agent, FindCommands, { pattern: "files/copy|FILES/MOVE" });
  expect(ids(found).sort()).toEqual([
    "system.files/copy-to",
    "system.files/move",
    "system.files/move-to",
  ]);
  expect(
    ids(await app.ok(app.agent, FindCommands, { query: "folder", pattern: "/copy|/move" })),
  ).toEqual(expect.arrayContaining(["system.files/move-to", "system.files/copy-to"]));
  const refused = await app.run(app.agent, FindCommands, { pattern: "(a+)+$" });
  expect(refused).toMatchObject({ code: "bad-pattern", error: expect.stringMatching(/group/) });
  for (const bad of ["(", "(a|a)*", ".*.*x", "a{2}b{3}", "a?a?a?a?", "\\p{L}", "x".repeat(301)])
    expect(refusedPattern(bad), bad).toBeTruthy();
  for (const good of ["git.*branch", "rename|move", "[(*+]", "files\\/new-\\w+", "colou?r"])
    expect(refusedPattern(good), good).toBeUndefined();
});

test("each caller finds what they may ask for", async () => {
  app = await start();
  const all = async (token: string) =>
    ids(await app.ok(token, FindCommands, { query: "write file mount index search", limit: 50 }));
  const [agent, bob, alice] = await Promise.all([app.agent, app.bob, app.alice].map(all));
  // an agent: only what is exposed to agents
  expect(agent).toContain("system.files/write");
  expect(agent).toContain("org.statewalker.search/reindex");
  expect(agent).not.toContain("org.statewalker.search/show");
  // a viewer: only what reads
  expect(bob).toContain("org.statewalker.search/reindex");
  expect(bob).not.toContain("system.files/write");
  expect(alice).toEqual(expect.arrayContaining(["system.files/write", "system.files/mount"]));
});

test("the index follows the fragments installed and removed, and is kept while the host is away", async () => {
  const data = mkdtempSync(join(tmpdir(), "search-commands-"));
  app = await start(["notes"], { data });
  const parking = { query: "automobile" };
  expect(ids(await app.ok(app.agent, FindCommands, parking))).toEqual([]);
  await app.owner("install", GARAGE);
  expect(ids(await app.ok(app.agent, FindCommands, parking))).toEqual([Park.id]);
  // one without labels is found by its title, by who may run it
  expect(ids(await app.ok(app.alice, FindCommands, { query: "wash" }))).toEqual([Wash.id]);
  expect(ids(await app.ok(app.agent, FindCommands, { query: "wash" }))).toEqual([]);
  await app.h.close();
  app = await start(["notes"], { data, again: true });
  expect(ids(await app.ok(app.agent, FindCommands, parking))).toEqual([Park.id]);
  await app.h.api("runtime", RT, "remove", GARAGE);
  expect(ids(await app.ok(app.agent, FindCommands, parking))).toEqual([]);
});

test("with a model, a command is found by its meaning too", async ({ skip }) => {
  skip(
    testHost === "archive",
    "an installed fragment is given no shipped files, so no model (#767)",
  );
  app = await start(["notes"], { shipped: await shipModel() });
  await app.owner("install", GARAGE);
  // the model knows a car for an automobile; no command says "car"
  const found = await app.ok(app.agent, FindCommands, { query: "car" });
  expect(found.commands.find((c: Json) => c.id === Park.id)?.by).toEqual(["meaning"]);
});
