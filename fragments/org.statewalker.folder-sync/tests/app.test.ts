// The fragment through its commands: two storages kept the same as their files change, by a
// periodic check, across a restart; who may; conflicts and deletions left to a person; what the
// explorer is told.

import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { toolName } from "@statewalker/core.sdk";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import {
  Delete,
  FileActionsFor,
  FilesInfo,
  Mount,
  NewFolder,
  RestoreFromTrash,
  Unmount,
} from "@statewalker/system.files/api";
import { afterEach, expect, test } from "vitest";
import {
  ListPairs,
  PairFolders,
  type PairInfo,
  ResolveConflict,
  SettleDeleted,
  SyncNow,
  UnpairFolders,
} from "../src/api.js";
import { Also, type App, start, until } from "./app.js";

const A = "resource://a";
const B = "resource://b";
const ended: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const end of ended.splice(0).reverse()) await end();
});
async function app(...args: Parameters<typeof start>) {
  const it = await start(...args);
  ended.push(() => it.h.close());
  return it;
}
async function folder() {
  const dir = await mkdtemp(join(tmpdir(), "folder-sync-"));
  ended.push(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

const pairOf = async (it: App): Promise<PairInfo> => (await it.run(ListPairs)).pairs[0];
const settled = (it: App) =>
  until(async () => {
    const pair = await pairOf(it);
    return !["waiting", "looking", "syncing"].includes(pair.state) && pair;
  });
const has = (it: App, uri: string, text: string) =>
  until(async () => (await it.read(uri)) === text);

test("two storages get each other's files, then each change", async () => {
  const it = await app();
  await it.write(`${A}/one.md`, "one");
  await it.write(`${B}/docs/two.md`, "two");
  const { pair } = await it.run(PairFolders, { a: A, b: B });
  expect(pair).toMatchObject({ a: A, b: B, state: "waiting" });
  await has(it, `${B}/one.md`, "one");
  await has(it, `${A}/docs/two.md`, "two");
  expect(await settled(it)).toMatchObject({ state: "synced", files: 2, conflicts: [] });

  await it.write(`${A}/one.md`, "one, changed");
  await has(it, `${B}/one.md`, "one, changed");
  await it.write(`${B}/new.md`, "new");
  await has(it, `${A}/new.md`, "new");
  await it.run(Delete, { uri: `${A}/docs/two.md`, confirm: false });
  await until(async () => (await it.read(`${B}/docs/two.md`)) === undefined);
  expect(await settled(it)).toMatchObject({ state: "synced", files: 2 });

  // no longer
  expect(await it.run(UnpairFolders, { id: pair.id, confirm: false })).toEqual({ a: A, b: B });
  expect((await it.run(ListPairs)).pairs).toEqual([]);
  await it.write(`${A}/one.md`, "alone");
  await new Promise((r) => setTimeout(r, 1500));
  expect(await it.read(`${B}/one.md`)).toBe("one, changed");
}, 60_000);

test("a change made outside, and one while the host was down, are found", async () => {
  const [dir, data] = [await folder(), await folder()];
  const it = await app(["a", { name: "disk", files: { backend: "node", root: dir } }], { data });
  await writeFile(join(dir, "x.txt"), "1");
  await it.run(PairFolders, { a: A, b: "resource://disk" });
  await has(it, `${A}/x.txt`, "1");
  await settled(it);

  await writeFile(join(dir, "x.txt"), "22");
  await it.run(SyncNow, { uri: `${A}/x.txt` });
  await has(it, `${A}/x.txt`, "22");
  await settled(it);

  await it.restart();
  await writeFile(join(dir, "y.txt"), "y");
  expect((await pairOf(it)).files).toBe(1);
  await it.run(SyncNow);
  await has(it, `${A}/y.txt`, "y");
  await it.write(`${A}/x.txt`, "333");
  await until(async () => (await readFile(join(dir, "x.txt"), "utf8")) === "333");
}, 60_000);

test("a file changed in both folders waits for a choice; the explorer says so", async () => {
  const it = await app();
  await it.write(`${A}/n.md`, "mine");
  await it.write(`${B}/n.md`, "theirs");
  await it.run(PairFolders, { a: A, b: B });
  const pair = await settled(it);
  expect(pair).toMatchObject({ state: "attention", conflicts: ["n.md"] });
  expect(await it.read(`${A}/n.md`)).toBe("mine");

  const { files } = await it.run(FilesInfo, { uris: [A, `${B}/n.md`] });
  expect(files[0].marks).toEqual([
    {
      icon: "arrow-left-right",
      title: "Synchronized with b",
      lines: [
        {
          title: "Folder",
          value: "/b",
          run: { command: "system.explorer/reveal", args: { uri: B } },
        },
        { title: "Last checked", time: pair.at },
      ],
      actions: [
        { title: "Synchronize Now", command: SyncNow.id, args: { uri: A } },
        { title: "Synchronized Folders", command: "org.statewalker.folder-sync/show" },
      ],
    },
  ]);
  expect(files[0].statuses).toMatchObject([{ severity: "conflict", word: "Conflicts: 1" }]);
  expect(files[1]).toMatchObject({ statuses: [{ severity: "conflict", word: "Conflict" }] });
  expect(files[1].marks).toBeUndefined();

  const { actions } = await it.run(FileActionsFor, { uris: [`${B}/n.md`] });
  expect(actions).toContainEqual(
    expect.objectContaining({
      title: "Compare the Two Versions",
      args: {
        before: { uri: `${B}/n.md`, label: "b" },
        after: { uri: `${A}/n.md`, label: "a" },
      },
    }),
  );
  const own = actions.filter((a: { command: string }) => a.command === ResolveConflict.id);
  expect(own.map((a: { title: string }) => a.title)).toEqual([
    "Keep This Version",
    "Keep the Other Version",
  ]);
  await it.run(ResolveConflict, own[0].args);
  await has(it, `${A}/n.md`, "theirs");
  expect(await settled(it)).toMatchObject({ state: "synced", conflicts: [] });
  await expect(it.run(ResolveConflict, own[0].args)).rejects.toThrow("waits for no choice");
}, 60_000);

test("a tool's call that replaces a version asks first, though no assistant is here to hold it", async () => {
  const it = await app();
  await it.write(`${A}/n.md`, "mine");
  await it.write(`${B}/n.md`, "theirs");
  await it.run(PairFolders, { a: A, b: B });
  await until(async () => (await pairOf(it)).conflicts.length === 1);
  const token = await it.h.login("alice");
  const call = (input?: object) =>
    it.call(
      "tool",
      toolName(ResolveConflict.id),
      { uri: `${A}/n.md`, keep: "this" },
      token,
      input,
    ) as Promise<{ asks?: object; state?: string; result?: object }>;
  const answer = async (said: object) => {
    const { asks, state } = await call({});
    const [key = ""] = Object.keys(asks ?? {});
    return call({ state, answers: { [key]: said } });
  };
  expect((await answer({ accepted: false })).result).toMatchObject({ cancelled: true });
  expect(await it.read(`${B}/n.md`)).toBe("theirs");
  await answer({ accepted: true, values: {} });
  await has(it, `${B}/n.md`, "mine");
  // an agent whose client takes no questions, with nobody to ask
  await it.write(`${A}/m.md`, "mine");
  await it.write(`${B}/m.md`, "theirs");
  const agent = { uri: `${A}/m.md`, keep: "this" } as const;
  await until(async () => (await pairOf(it)).conflicts.includes("m.md"));
  await expect(
    it.call("run", ResolveConflict.id, agent, asAgent(token, "helper")),
  ).rejects.toMatchObject({
    code: "nobody-to-ask",
  });
  // the person's own token says nothing of it: the call is a tool's all the same
  await expect(it.call("tool", toolName(ResolveConflict.id), agent, token)).rejects.toMatchObject({
    code: "nobody-to-ask",
  });
  expect(await it.read(`${B}/m.md`)).toBe("theirs");
  // the person themselves is not asked
  await it.run(ResolveConflict, agent);
  await has(it, `${B}/m.md`, "mine");
}, 60_000);

test("many files deleted at once stay in the other folder until a person says", async () => {
  const it = await app();
  for (let i = 0; i < 6; i++) await it.write(`${A}/d/${i}.md`, `${i}`);
  await it.run(PairFolders, { a: A, b: B });
  const { id } = await until(async () => (await pairOf(it)).files === 6 && settled(it));
  await it.run(Delete, { uri: `${A}/d`, confirm: false });
  await until(async () => (await pairOf(it)).deleted === 6);
  expect(await it.read(`${B}/d/3.md`)).toBe("3");
  expect(await it.run(SettleDeleted, { id, do: "restore" })).toEqual({ files: 6 });
  await has(it, `${A}/d/3.md`, "3");
  await settled(it);
  await it.run(Delete, { uri: `${A}/d`, confirm: false });
  await until(async () => (await pairOf(it)).deleted === 6);
  await it.run(SettleDeleted, { id, do: "delete" });
  await until(async () => (await it.read(`${B}/d/3.md`)) === undefined);
}, 60_000);

test("what comes back from the trash comes back to both folders, and the trash is no file of theirs", async () => {
  const it = await app();
  for (let i = 0; i < 6; i++) await it.write(`${A}/d/${i}.md`, `${i}`);
  await it.write(`${A}/one.md`, "one");
  await it.run(PairFolders, { a: A, b: B });
  await until(async () => (await pairOf(it)).files === 7 && settled(it));

  const one = await it.run(Delete, { uri: `${A}/one.md`, confirm: false });
  await until(async () => (await it.read(`${B}/one.md`)) === undefined);
  expect(await settled(it)).toMatchObject({ state: "synced", files: 6 });
  await it.run(RestoreFromTrash, { refs: one.trashed });
  await has(it, `${B}/one.md`, "one");
  expect(await settled(it)).toMatchObject({ state: "synced", files: 7, conflicts: [] });

  // many: the other folder still waits for a person's word, which it then needs no more
  const many = await it.run(Delete, { uri: `${A}/d`, confirm: false });
  await until(async () => (await pairOf(it)).deleted === 6);
  await it.run(RestoreFromTrash, { refs: many.trashed });
  await until(async () => !(await pairOf(it)).deleted && settled(it));
  expect(await it.read(`${A}/d/3.md`)).toBe("3");
  expect(await it.read(`${B}/d/3.md`)).toBe("3");
}, 60_000);

test("the question before a delete can say which copies go too, to who sees the pair", async () => {
  const it = await app();
  await it.write(`${A}/plan.md`, "p");
  await it.run(PairFolders, { a: A, b: B });
  await until(async () => (await pairOf(it)).files === 1);
  expect((await it.run(Also, { uris: [`${B}/plan.md`] })).uris).toEqual([`${A}/plan.md`]);
  expect((await it.run(Also, { uris: [`${A}/d`, B] })).uris).toEqual([`${B}/d`]);
}, 60_000);

test("another storage under the same name overwrites nothing", async () => {
  const [first, second] = [await folder(), await folder()];
  await writeFile(join(first, "n.md"), "first");
  await writeFile(join(second, "n.md"), "second");
  const it = await app();
  const mount = (root: string) => it.run(Mount, { name: "disk", backend: "node", root });
  await mount(first);
  await it.run(PairFolders, { a: A, b: "resource://disk" });
  await has(it, `${A}/n.md`, "first");
  await settled(it);
  await it.run(Unmount, { name: "disk", confirm: false });
  await mount(second);
  await it.run(SyncNow);
  await until(async () => (await pairOf(it)).conflicts.length === 1);
  expect(await it.read(`${A}/n.md`)).toBe("first");
  expect(await readFile(join(second, "n.md"), "utf8")).toBe("second");
}, 60_000);

test("a name that an address reads otherwise: what came is what is read next", async () => {
  const it = await app();
  const name = "C%23 100%25 notes.md"; // "C# 100% notes.md"
  await it.write(`${A}/${name}`, "one");
  await it.run(PairFolders, { a: A, b: B });
  await has(it, `${B}/${name}`, "one");
  await it.write(`${A}/${name}`, "one, two");
  await has(it, `${B}/${name}`, "one, two");
  await it.write(`${B}/${name}`, "one, two, three");
  await has(it, `${A}/${name}`, "one, two, three");
  expect((await pairOf(it)).conflicts).toEqual([]);
}, 60_000);

test("a disk's folder that cannot be read any more: its one file stays in the other folder", async () => {
  // (the administrator may read everything)
  if (process.getuid?.() === 0) {
    process.seteuid?.(65534);
    ended.push(async () => process.seteuid?.(0));
  }
  const root = await folder();
  const closed = join(root, "closed");
  await mkdir(closed);
  await writeFile(join(closed, "one.md"), "1");
  await writeFile(join(root, "two.md"), "2");
  await writeFile(join(root, "three.md"), "3");
  const it = await app(["a", { name: "disk", files: { backend: "node", root } }]);
  await it.run(PairFolders, { a: A, b: "resource://disk" });
  await has(it, `${A}/closed/one.md`, "1");
  await settled(it);
  await chmod(closed, 0);
  ended.push(() => chmod(closed, 0o755));
  await it.run(SyncNow);
  await until(async () => (await pairOf(it)).deleted === 1);
  expect(await it.read(`${A}/closed/one.md`)).toBe("1");
  await chmod(closed, 0o755);
  await it.run(SyncNow);
  await until(async () => (await pairOf(it)).deleted === 0);
  expect(await settled(it)).toMatchObject({ state: "synced", files: 3 });
  expect(await it.read(`${A}/closed/one.md`)).toBe("1");
}, 60_000);

test("folders that cannot be paired", async () => {
  const it = await app();
  for (const uri of [`${A}/x`, `${A}/x/in`, `${B}/y`])
    await it.run(NewFolder, { uri }).catch(() => {});
  await it.write(`${A}/x/in/f.md`, "f");
  await it.write(`${B}/y/z/g.md`, "g");
  const pair = (a: string, b: string, more = {}) => it.run(PairFolders, { a, b, ...more });
  await expect(pair(`${A}/x`, `${A}/x/in`)).rejects.toThrow("inside the other");
  await expect(pair(A, A)).rejects.toThrow("inside the other");
  await expect(pair(A, `${B}/none`)).rejects.toThrow("is not a folder");
  await expect(pair(`${A}/x/in/f.md`, B)).rejects.toThrow("is not a folder");
  await expect(pair("resource://none", B)).rejects.toThrow("is not a folder");
  await pair(A, B);
  await expect(pair(B, A)).rejects.toThrow("synchronized already");
  // what a gets would come to b/y, so to a/y, …
  await expect(pair(`${B}/y`, A)).rejects.toThrow("without end");
  await pair(`${A}/x`, `${A}/copy`, { create: true });
  await has(it, `${B}/copy/in/f.md`, "f");
}, 60_000);

test("only who may change both folders pairs them, and sees them paired", async () => {
  const it = await app();
  await it.write(`${A}/f.md`, "f");
  await it.write(`${A}/secret/s.md`, "s");
  await expect(it.runAs("carol", PairFolders, { a: A, b: B })).rejects.toThrow();
  await it.call("setRules", [{ path: `${A}/secret`, mode: "read", user: "bob" }]);
  await expect(it.runAs("bob", PairFolders, { a: A, b: B })).rejects.toThrow("may not change");
  await it.call("setRules", [{ path: B, mode: "hidden", user: "bob" }]);
  await expect(it.runAs("bob", PairFolders, { a: A, b: B })).rejects.toThrow("No resource");
  await expect(it.run(PairFolders, { a: A, b: B })).rejects.toThrow("Not everyone");

  // a file fewer may read than its copy is left out
  await it.call("setRules", [{ path: `${A}/secret`, mode: "hidden", user: "bob" }]);
  await it.run(PairFolders, { a: A, b: B });
  await has(it, `${B}/f.md`, "f");
  expect(await settled(it)).toMatchObject({ state: "synced", leftOut: 1 });
  expect(await it.read(`${B}/secret/s.md`)).toBeUndefined();

  // hidden since: the pair is not told of, and copies nothing more
  await it.call("setRules", [{ path: B, mode: "hidden", user: "bob" }]);
  expect(await it.runAs("bob", ListPairs)).toEqual({ pairs: [] });
  expect(
    (await it.runAs("bob", FilesInfo, { uris: [A] })).files.flatMap(
      (f: { marks?: unknown[] }) => f.marks ?? [],
    ),
  ).toEqual([]);
  await expect(it.runAs("bob", SyncNow, { uri: A })).rejects.toThrow("paired with no folder");
  const seen = await it.runAs("carol", ListPairs);
  expect(seen.pairs).toHaveLength(1);
  await expect(it.runAs("carol", SyncNow, { uri: A })).rejects.toThrow();
}, 60_000);
