// The commands that give a project an index, change what it is made of and take it away: what a
// search then finds, what the manifest holds, and who may do it.

import { Subscriber } from "@statewalker/core.host/testing";
import { testHost } from "@statewalker/core.host.node/testing";
import { defineFragment, provide } from "@statewalker/core.sdk";
import { PIECES, Step } from "@statewalker/fragment.build/api";
import { EditMount, Mount, ReadFile, WriteFile } from "@statewalker/system.files/api";
import { dialogsView, ShowWorkbench } from "@statewalker/system.workbench/api";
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
import { catalog, type Json, RT, start } from "./app.js";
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
  expect(await ok(alice, RemoveIndex, { project: "Site", confirm: false })).toEqual({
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
    await ok(alice, RemoveIndex, { project: "Site", confirm: false });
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
  await ok(alice, RemoveIndex, { project: "Site", kinds: ["parts"], confirm: false });
  expect(await find("martph")).toEqual([]);
  expect(await find("smartphones")).toHaveLength(3);
  // and made anew, though nothing read the project in between
  await ok(alice, UpdateIndex, { project: "Site", kinds: ["parts"] });
  await expect.poll(() => find("martph"), WAIT).toHaveLength(3);
}, 30_000);

test("the vectors of one project are removed and made again", async ({ skip }) => {
  skip(
    testHost === "archive",
    "an installed fragment is given no shipped files, so no model (#767)",
  );
  const { ok, alice, status } = await seeded({ shipped: await shipModel() });
  await expect.poll(async () => (await status()).meaning, WAIT).toBe(3);
  expect((await status()).kinds).toEqual(["words", "meaning"]);
  await ok(alice, RemoveIndex, { project: "Site", kinds: ["meaning"], confirm: false });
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
  expect(await run(alice, RemoveIndex, { project: SITE, confirm: false })).toMatchObject({
    code: "bad-manifest",
  });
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
  // an agent may too, but its word is no person's yes
  const asked = await run(agent, RemoveIndex, { project: "Site", confirm: false });
  expect(asked.code).toBe("nobody-to-ask");
  expect(await stored()).toEqual(before);
  await ok(alice, RemoveIndex, { project: "Site", confirm: false });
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

test("who sees one folder of a project is not told of the folders its manifest names", async () => {
  const { ok, owner, alice, bob, find } = await seeded();
  await ok(alice, CreateIndex, { project: "Site", exclude: ["secret"], extensions: ["md"] });
  expect(await find("smartphones")).toHaveLength(2);
  const seen = async (token: string, under: string) =>
    (await ok(token, Status, { under })).indexes[0];
  const taken = { exclude: ["secret"], extensions: ["md"] };
  expect(await seen(bob, SITE)).toMatchObject(taken);
  await owner("setRules", [
    { path: SITE, mode: "hidden", role: "viewer" },
    { path: `${SITE}/drafts`, mode: "read", role: "viewer" },
  ]);
  const his = await seen(bob, `${SITE}/drafts`);
  expect(his).toMatchObject({ on: true, documents: 1 });
  expect(his).not.toHaveProperty("exclude");
  expect(his).not.toHaveProperty("extensions");
  expect(await seen(alice, `${SITE}/drafts`)).toMatchObject(taken);
}, 30_000);

test("an index removed while it is being filled stays empty, and is whole once it is back", async () => {
  const { ok, alice, find, status, write } = await seeded();
  for (let i = 0; i < 40; i++) await write(`${SITE}/more/${i}.md`, `# ${i}\nSmartphones ${i}.`);
  for (let i = 0; i < 3; i++) {
    // asked for, not waited for
    void find("smartphones").catch(() => {});
    await new Promise((next) => setTimeout(next, i * 15));
    await ok(alice, RemoveIndex, { project: "Site", confirm: false });
    expect(await find("smartphones")).toEqual([]);
    await expect.poll(async () => (await status()).working, WAIT).toBe(false);
    expect(await status()).toMatchObject({ on: false, documents: 0 });
    await ok(alice, CreateIndex, { project: "Site" });
  }
  await expect.poll(async () => (await status()).documents, WAIT).toBe(43);
}, 60_000);

test("while a manifest is damaged the index is as it was chosen, after a sleep too", async () => {
  const { h, ok, alice, find, status, write } = await seeded();
  const good = await ok(alice, CreateIndex, { project: "Site", exclude: ["drafts"] });
  expect(await find("smartphones")).toEqual(["data.txt", "index.md"]);
  const damaged = '{ "name": "Site", ';
  await write(MANIFEST, damaged);
  await write(`${SITE}/drafts/new.md`, "# New\nSmartphones anew.");
  for (const sleeps of [false, true]) {
    if (sleeps) await h.sleep();
    await ok(alice, Reindex, { under: SITE });
    expect(await find("smartphones")).toEqual(["data.txt", "index.md"]);
    expect((await status()).exclude).toEqual(good.index.exclude);
  }
  // and one that is off stays off
  await write(MANIFEST, JSON.stringify({ settings: { [`${ID}/indexed`]: false } }));
  expect(await find("smartphones")).toEqual([]);
  await write(MANIFEST, damaged);
  await h.sleep();
  expect(await find("smartphones")).toEqual([]);
  expect((await status()).on).toBe(false);
  await write(MANIFEST, "{}");
  await expect.poll(() => find("smartphones"), WAIT).toHaveLength(4);
}, 30_000);

test("of several projects with one name, none is taken: the address says which", async () => {
  const { run, ok, alice, stored, write } = await seeded();
  const other = "resource://notes/copy";
  await write(`${other}/.project/manifest.json`, JSON.stringify({ name: "Site" }));
  // a project may be named as another's address
  await write("resource://notes/odd/.project/manifest.json", JSON.stringify({ name: other }));
  const before = await stored();
  for (const command of [CreateIndex, UpdateIndex, RemoveIndex]) {
    const refused = await run(alice, command, { project: "Site" });
    expect(refused).toMatchObject({ code: "several-projects" });
    expect(refused.error).toContain("Say which one by its folder: /notes/copy, /notes/site");
  }
  expect(await stored()).toEqual(before);
  expect(
    (await ok(alice, RemoveIndex, { project: `${other}/`, confirm: false })).index.project,
  ).toBe(other);
  expect((await stored()).settings).toBeUndefined();
}, 30_000);

test("vectors that the application's declaration keeps on are not dropped", async ({ skip }) => {
  skip(
    testHost === "archive",
    "an installed fragment is given no shipped files, so no model (#767)",
  );
  const projects = [{ path: SITE, settings: { [`${ID}/meaning`]: true } }];
  const { ok, alice, status, write } = await seeded({ shipped: await shipModel(), projects });
  await expect.poll(async () => (await status()).meaning, WAIT).toBe(3);
  const { index } = await ok(alice, RemoveIndex, {
    project: SITE,
    kinds: ["meaning"],
    confirm: false,
  });
  expect(index.kinds).toEqual(["words", "meaning"]);
  expect((await status()).meaning).toBe(3);
  await write(`${SITE}/car.md`, "# Car");
  await expect.poll(async () => (await status()).meaning, WAIT).toBe(4);
}, 30_000);

test("a storage mounted, or moved, is in the status at once", async () => {
  const { ok, alice } = await seeded();
  await ok(alice, Search, { query: "roof" });
  const projects = async () => {
    const { indexes } = (await ok(alice, Status, {})) as Json;
    await ok(alice, Unread, {});
    return indexes.map((i: Json) => i.project);
  };
  await ok(alice, Mount, { name: "box", backend: "sqlite" });
  expect(await projects()).toContain("resource://box");
  await ok(alice, EditMount, { name: "box", mountPoint: "crate" });
  const moved = await projects();
  expect(moved).toContain("resource://crate");
  expect(moved).not.toContain("resource://box");
});

/** Presses Undo in the notification that says `said`, on `user`'s page. */
async function undo(tab: Subscriber, user: string, said: string) {
  const box = dialogsView(user);
  // biome-ignore lint/suspicious/noExplicitAny: a view's data
  const notice = (): any => tab.model(box)?.notifications?.find((n: any) => n.message === said);
  await tab.until(() => notice());
  const [{ label, command, args }] = notice().actions;
  expect(label).toBe("Undo");
  await tab.act(box, "run", { command, args });
}

test("an index removed is made again by Undo, of the kinds it had", async () => {
  const { ok, alice, h, status } = await seeded();
  const tab = new Subscriber("tab", (await h.connect(RT)) as never);
  await ok(alice, ShowWorkbench);
  await ok(alice, UpdateIndex, { project: "Site", kinds: ["words", "parts"] });
  await ok(alice, RemoveIndex, { project: "Site", kinds: ["parts"], confirm: false });
  expect((await status()).kinds).toEqual(["words"]);
  await undo(tab, "alice", "Index removed: site");
  // filled to its end too: what still loads a module as the file's last test ends fails the run (#1051)
  await expect
    .poll(() => status(), WAIT)
    .toMatchObject({ kinds: ["words", "parts"], documents: 3, working: false });
}, 30_000);
