// The commands that give a project an index, change what it is made of and take it away: what a
// search then finds, what the manifest holds, and who may do it.

import { defineFragment, provide } from "@statewalker/core.sdk";
import { PIECES, Step } from "@statewalker/fragment.build/api";
import { ReadFile, WriteFile } from "@statewalker/system.files/api";
import { afterEach, expect, test, vi } from "vitest";
import {
  CreateIndex,
  FindCommands,
  ID,
  Reindex,
  RemoveIndex,
  Search,
  Status,
  Unread,
  UpdateIndex,
} from "../src/api.js";
import { catalog, type Json, start } from "./app.js";
import { shipModel } from "./model.js";

// ---- a fragment whose step fails on one file ---------------------------------------------------
const BROKEN = "org.example.broken";
catalog.fragments.set(
  BROKEN,
  defineFragment({
    id: BROKEN,
    contributes: [
      provide(Step, {
        level: "workspace",
        create: () => ({
          id: BROKEN,
          builders: () => [
            {
              id: BROKEN,
              inputs: [PIECES],
              outputs: [`${BROKEN}/done`],
              async run(ctx) {
                if (ctx.key === "bad.md") throw new Error("not this one");
              },
            },
          ],
        }),
      }),
    ],
  }) as never,
);

let app: Awaited<ReturnType<typeof start>>;
afterEach(() => app?.h.close());

const SITE = "resource://notes/site";
const MANIFEST = `${SITE}/.project/manifest.json`;
const WAIT = { timeout: 10_000 };

async function seeded(options: Parameters<typeof start>[1] = {}, manifest: object = {}) {
  app = await start(["notes"], options);
  const { ok, alice } = app;
  const write = (uri: string, text: string) => ok(alice, WriteFile, { uri, text });
  await write(MANIFEST, JSON.stringify({ name: "Site", author: "Ann", ...manifest }));
  await write(`${SITE}/index.md`, "# Home\nSmartphones for sale.");
  await write(`${SITE}/drafts/plan.md`, "# Plan\nSmartphones next year.");
  await write(`${SITE}/data.txt`, "Smartphones in stock.");
  await write("resource://notes/other.md", "# Other\nSmartphones elsewhere.");
  const find = async (query: string, under = SITE): Promise<string[]> =>
    (await ok(alice, Search, { query, under })).results.map((r: Json) => r.path).sort();
  const status = async (under = SITE): Promise<Json> =>
    (await ok(alice, Status, { under })).indexes[0];
  const stored = async () => JSON.parse((await ok(alice, ReadFile, { uri: MANIFEST })).text);
  return { ...app, write, find, status, stored };
}

test("a project's index is removed and stays off, the others and the files as they were; created again, it finds them all", async () => {
  const { h, ok, alice, find, status, stored, write } = await seeded();
  expect(await find("smartphones")).toEqual(["data.txt", "drafts/plan.md", "index.md"]);
  expect(await ok(alice, RemoveIndex, { project: "Site" })).toEqual({
    index: { project: SITE, on: false, kinds: [] },
  });
  expect(await find("smartphones")).toEqual([]);
  expect(await status()).toMatchObject({ on: false, kinds: [], documents: 0, working: false });
  expect(await find("smartphones", "resource://notes")).toEqual(["other.md"]);
  // the rest of the manifest is as it was
  expect(await stored()).toEqual({
    name: "Site",
    author: "Ann",
    settings: { [`${ID}/indexed`]: false },
  });
  // neither a change, a sleep nor a reindex brings it back
  await write(`${SITE}/new.md`, "# New\nSmartphones anew.");
  await h.sleep();
  expect((await ok(alice, Reindex, { under: SITE })).indexes[0]).toMatchObject({ documents: 0 });
  expect(await find("smartphones")).toEqual([]);
  expect((await ok(alice, CreateIndex, { project: SITE })).index.on).toBe(true);
  await expect.poll(async () => (await status()).documents, WAIT).toBe(4);
  expect(await find("smartphones")).toEqual(["data.txt", "drafts/plan.md", "index.md", "new.md"]);
}, 30_000);

test("removed and created again at once, the index is whole", async () => {
  const { ok, alice, find } = await seeded();
  expect(await find("smartphones")).toHaveLength(3);
  for (let i = 0; i < 3; i++) {
    await ok(alice, RemoveIndex, { project: "Site" });
    await ok(alice, CreateIndex, { project: "Site" });
  }
  await expect.poll(() => find("smartphones"), WAIT).toHaveLength(3);
}, 30_000);

test("an index takes only the files chosen, and follows another choice", async () => {
  const { ok, alice, find, status, stored, write } = await seeded();
  await ok(alice, CreateIndex, { project: "Site", extensions: [".MD"], exclude: ["/drafts/"] });
  expect(await find("smartphones")).toEqual(["index.md"]);
  expect(await status()).toMatchObject({ extensions: ["md"], exclude: ["drafts"], documents: 1 });
  await write(`${SITE}/drafts/more.md`, "# More\nSmartphones again.");
  expect(await find("smartphones")).toEqual(["index.md"]);
  // what is not named stays
  await ok(alice, UpdateIndex, { project: "Site", exclude: [] });
  await expect
    .poll(() => find("smartphones"), WAIT)
    .toEqual(["drafts/more.md", "drafts/plan.md", "index.md"]);
  await ok(alice, UpdateIndex, { project: "Site", extensions: ["txt"] });
  await expect.poll(() => find("smartphones"), WAIT).toEqual(["data.txt"]);
  await ok(alice, UpdateIndex, { project: "Site", extensions: [] });
  await expect.poll(() => find("smartphones"), WAIT).toHaveLength(4);
  expect(Object.keys((await stored()).settings)).toEqual([`${ID}/indexed`]);
}, 30_000);

test("one project has parts of words, the others not; removing that kind leaves the words", async () => {
  const { ok, alice, find, status } = await seeded();
  expect(await find("martph")).toEqual([]);
  const made = await ok(alice, UpdateIndex, { project: "Site", kinds: ["parts"] });
  expect(made.index.kinds).toEqual(["words", "parts"]);
  await expect.poll(() => find("martph"), WAIT).toHaveLength(3);
  await expect.poll(async () => (await status()).parts, WAIT).toBe(3);
  expect(await find("martph", "resource://notes")).toEqual([
    "data.txt",
    "drafts/plan.md",
    "index.md",
  ]);
  await ok(alice, RemoveIndex, { project: "Site", kinds: ["parts"] });
  expect(await find("martph")).toEqual([]);
  expect(await find("smartphones")).toHaveLength(3);
  // and made anew, though nothing read the project in between
  await ok(alice, UpdateIndex, { project: "Site", kinds: ["parts"] });
  await expect.poll(() => find("martph"), WAIT).toHaveLength(3);
}, 30_000);

test("the vectors of one project are removed and made again", async () => {
  const { ok, alice, status } = await seeded({ shipped: await shipModel() });
  await expect.poll(async () => (await status()).meaning, WAIT).toBe(3);
  expect((await status()).kinds).toEqual(["words", "meaning"]);
  await ok(alice, RemoveIndex, { project: "Site", kinds: ["meaning"] });
  expect(await status()).toMatchObject({ kinds: ["words"], documents: 3 });
  expect(await status()).not.toHaveProperty("meaning");
  await ok(alice, UpdateIndex, { project: "Site", kinds: ["meaning"] });
  await expect.poll(async () => (await status()).meaning, WAIT).toBe(3);
}, 30_000);

test("a file that a step fails on is counted, and named with why, to who may read it", async () => {
  const { ok, owner, alice, bob, write, status } = await seeded();
  await owner("install", BROKEN);
  await write(`${SITE}/bad.md`, "# Bad");
  await ok(alice, Search, { query: "anything", under: SITE });
  await expect.poll(async () => (await status()).failed, WAIT).toBe(1);
  const unread = async (token: string) => (await ok(token, Unread, { under: SITE })).indexes[0];
  expect((await unread(alice)).files).toEqual([
    { path: "bad.md", reason: "failed", error: expect.stringContaining("not this one") },
  ]);
  await owner("setRules", [{ path: `${SITE}/bad.md`, mode: "hidden", role: "viewer" }]);
  expect(await unread(bob)).toMatchObject({ files: [], total: 0 });
  expect((await ok(bob, Status, { under: SITE })).indexes[0]).not.toHaveProperty("failed");
}, 30_000);

test("a manifest edited by hand is heeded, and kept when it is damaged", async () => {
  const { run, alice, find, write, ok } = await seeded();
  expect(await find("smartphones")).toHaveLength(3);
  await write(MANIFEST, JSON.stringify({ name: "Site", settings: { [`${ID}/indexed`]: false } }));
  await vi.waitFor(async () => expect(await find("smartphones")).toEqual([]), 5000);
  await write(MANIFEST, '{ "name": "Site", ');
  expect(await run(alice, RemoveIndex, { project: SITE })).toMatchObject({ code: "bad-manifest" });
  expect((await ok(alice, ReadFile, { uri: MANIFEST })).text).toBe('{ "name": "Site", ');
}, 30_000);

test("who may write the project manages its index, agents too; a project not there is refused", async () => {
  const { run, ok, owner, alice, bob, agent, stored } = await seeded();
  const before = await stored();
  for (const command of [CreateIndex, UpdateIndex, RemoveIndex]) {
    expect((await run(bob, command, { project: "Site" })).status).toBe(403);
    expect((await run(alice, command, { project: "Nowhere" })).code).toBe("not-a-project");
    // files outside every project have no manifest to say it in
    expect((await run(alice, command, { project: "resource://notes" })).code).toBe("not-a-project");
  }
  expect(await stored()).toEqual(before);
  expect((await run(agent, RemoveIndex, { project: "Site" })).status).toBe(200);
  expect((await run(alice, UpdateIndex, { project: "Site", kinds: [] })).code).toBe("no-index");
  await owner("setRules", [{ path: SITE, mode: "read", agent: true }]);
  expect((await run(agent, CreateIndex, { project: "Site" })).status).not.toBe(200);
  expect((await stored()).settings).toEqual({ [`${ID}/indexed`]: false });
  const found = await ok(agent, FindCommands, { tags: ["indexes.manage"] });
  expect(found.commands.map((c: Json) => [c.id, c.access]).sort()).toEqual([
    [CreateIndex.id, "write"],
    [RemoveIndex.id, "write"],
    [UpdateIndex.id, "write"],
  ]);
}, 30_000);
