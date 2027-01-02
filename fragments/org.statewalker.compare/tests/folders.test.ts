// Folders compared in a runtime: through the commands, each as its caller, and in the view.

import { Subscriber } from "@statewalker/core.host/testing";
import { localHost } from "@statewalker/core.host.node";
import "@statewalker/core.host.node/backends";
import {
  type AnyFragment,
  type Application,
  newCatalog,
  shownPath,
  withServer,
} from "@statewalker/core.sdk";
import filesRuntime from "@statewalker/system.files";
import { FileActionsFor, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { dialogsView, ShowWorkbench } from "@statewalker/system.workbench/api";
import { afterEach, expect, test } from "vitest";
import {
  Compare,
  type ComparedFile,
  CompareFolders,
  CompareWith,
  ID,
  ShowFolders,
} from "../src/api.js";
import compare from "../src/index.js";

// biome-ignore lint/suspicious/noExplicitAny: a view's model and a command's answer are any JSON
type Json = any;

const FRAGMENTS: AnyFragment[] = [l10n, workbench, withServer(filesRuntime, filesServer), compare];
const application: Application = {
  id: "org.statewalker.compare.tests",
  version: "1.0.0",
  title: "Compare (tests)",
  fragments: FRAGMENTS.map((f) => f.id),
};
const RT = "alice/compare";
const N = "resource://notes";
let close: (() => Promise<unknown>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

/** A runtime of alice's, shared with carol who only reads: `notes` and `other`. */
async function start(files: Record<string, string>, more: object[] = []) {
  const h = localHost(newCatalog([application], FRAGMENTS), {});
  close = () => h.close();
  await h.login("alice");
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: application.id,
    mounts: ["notes", "other", ...more],
  });
  await h.api("runtime", RT, "share", "carol", "viewer");
  const run = async (command: { id: string }, args: object = {}, user = "alice"): Promise<Json> => {
    const res = await h.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${await h.login(user)}` },
        body: JSON.stringify({ name: RT, args: [command.id, args] }),
      }),
    );
    const body = (await res.json()) as { value?: unknown; error?: { message: string } };
    if (body.error) throw new Error(body.error.message);
    return body.value;
  };
  for (const [path, text] of Object.entries(files))
    await run(WriteFile, { uri: `resource://${path}`, text });
  return { h, run };
}
const said = (files: ComparedFile[]) =>
  Object.fromEntries(files.map((f) => [f.path, `${f.state} ${f.left}/${f.right}`]));

const THREE = {
  "notes/base/a.txt": "a",
  "notes/base/b.txt": "b",
  "notes/base/c/d.txt": "d",
  "notes/mine/a.txt": "A",
  "notes/mine/b.txt": "b",
  "notes/mine/c/d.txt": "d",
  "notes/mine/new.txt": "n",
  "other/theirs/a.txt": "Z",
  "other/theirs/b.txt": "b",
};
const folders = { left: `${N}/mine`, base: `${N}/base`, right: "resource://other/theirs" };

test("three folders, on any storages, are compared file by file", async () => {
  const { run } = await start(THREE);
  const all = await run(CompareFolders, { ...folders, all: true });
  expect(said(all.files)).toEqual({
    "a.txt": "conflict changed/changed",
    "b.txt": "same same/same",
    "c/d.txt": "deleted same/deleted",
    "new.txt": "new new/same",
  });
  const short = await run(CompareFolders, folders);
  expect(Object.keys(said(short.files))).toEqual(["a.txt", "c/d.txt", "new.txt"]);
  expect(short.same).toBe(1);
  // some files alone, one there is not among them
  const some = await run(CompareFolders, { ...folders, paths: ["a.txt", "none"], all: true });
  expect(said(some.files)).toEqual({
    "a.txt": "conflict changed/changed",
    none: "same same/same",
  });
  // a file written again with as many bytes is not taken for what it was
  await run(WriteFile, { uri: `${N}/mine/b.txt`, text: "x" });
  expect(said((await run(CompareFolders, folders)).files)["b.txt"]).toBe("changed changed/same");
});

test("two folders are compared with the right one as the base; what is no folder is said", async () => {
  const { run } = await start(THREE);
  const two = await run(CompareFolders, { left: `${N}/mine`, right: `${N}/base` });
  expect(said(two.files)).toEqual({ "a.txt": "changed changed/same", "new.txt": "new new/same" });
  for (const uri of [`${N}/none`, `${N}/mine/a.txt`, "resource://nowhere"])
    await expect(run(CompareFolders, { left: uri, right: `${N}/base` })).rejects.toThrow(
      `${shownPath(uri)} is not a folder`,
    );
});

test("the menu of folders offers it: one asks for the other, two or three are compared", async () => {
  const { run } = await start(THREE);
  const offered = async (...uris: string[]) =>
    (await run(FileActionsFor, { uris })).actions
      .filter((a: Json) => a.command.startsWith(ID))
      .map((a: Json) => [a.title, a.command, a.args]);
  const { left, base, right } = folders;
  expect(await offered(left)).toEqual([["Compare With…", CompareWith.id, { uri: left }]]);
  expect(await offered(left, right)).toEqual([
    ["Compare These Two Folders", ShowFolders.id, { left, right }],
  ]);
  expect(await offered(base, left, right)).toEqual([
    ["Compare These Three Folders", ShowFolders.id, { base, left, right }],
  ]);
  expect(await offered(left, `${N}/base/a.txt`)).toEqual([]);
  expect(await offered(left, right, base, N)).toEqual([]);
});

test("two comparisons of one file are told apart by their titles", async () => {
  const { h, run } = await start(THREE);
  const tab = new Subscriber("alice", await h.connectWith(await h.login("alice"), RT));
  const uri = `${N}/base/a.txt`;
  const titleOf = async (label: string, other: string) => {
    const before = { uri: other, label };
    const { surfaceId } = await run(Compare, { before, after: { uri } });
    await tab.until(() => !!(tab.model(surfaceId) as Json)?.title);
    return (tab.model(surfaceId) as Json).title;
  };
  expect(await titleOf("Agreed", `${N}/base/b.txt`)).toBe("Compare: a.txt (Agreed ↔ Now)");
  expect(await titleOf("Version 2", `${N}/base/c/d.txt`)).toBe("Compare: a.txt (Version 2 ↔ Now)");
});

test("the view names the folders, takes other roles, and is read again when a file changes", async () => {
  const { h, run } = await start(THREE);
  const { surfaceId } = await run(ShowFolders, folders, "carol");
  const tab = new Subscriber("carol", await h.connectWith(await h.login("carol"), RT));
  const model = () => tab.model(surfaceId) as Json;
  await tab.until(() => !!model()?.left);
  expect(model()).toMatchObject({ ...folders, title: "Compare: mine ↔ theirs" });
  expect(model().folders).toHaveLength(3);
  // the same folders in other roles: the same view
  await tab.act(surfaceId, "roles", { left: folders.right, right: folders.left, base: "" });
  await tab.until(() => model().left === folders.right);
  expect(model()).toMatchObject({ right: folders.left, base: "" });
  // no folder but these
  await tab.act(surfaceId, "roles", { left: N, right: folders.left });
  expect(model().left).toBe(folders.right);
  const { rev } = model();
  await run(WriteFile, { uri: `${N}/base/deep/new.txt`, text: "n" });
  await tab.until(() => model().rev > rev);
  expect((await run(ShowFolders, folders, "carol")).surfaceId).toBe(surfaceId);
});

test("a file or a folder hidden from the caller is not told of", async () => {
  const { h, run } = await start(THREE);
  await h.api("runtime", RT, "setRules", [
    { path: `${N}/mine/new.txt`, mode: "hidden", user: "carol" },
    { path: "resource://other/theirs", mode: "hidden", user: "carol" },
  ]);
  const { files } = await run(
    CompareFolders,
    { left: `${N}/mine`, right: `${N}/base`, paths: ["a.txt", "new.txt"] },
    "carol",
  );
  expect(said(files)).toEqual({ "a.txt": "changed changed/same" });
  for (const command of [CompareFolders, ShowFolders])
    await expect(run(command, folders, "carol")).rejects.toThrow(/theirs/);
});

test("the folder to compare with is chosen from a list, or typed as the explorer shows it", async () => {
  const { h, run } = await start(THREE, [
    { name: "far", mountPoint: "far-files", title: "Far Files" },
  ]);
  await run(WriteFile, { uri: "resource://far-files/mine/a.txt", text: "A" });
  await run(ShowWorkbench);
  const tab = new Subscriber("alice", await h.connectWith(await h.login("alice"), RT));
  const view = dialogsView("alice");
  const dialog = () => (tab.model(view) as Json)?.dialog;
  const answer = (values: object) =>
    tab.act(view, "answer", { id: dialog().id, choice: "ok", values });
  const asked = run(CompareWith, { uri: `${N}/mine` });
  await tab.until(() => !!dialog());
  const [listed] = dialog().inputs;
  // the same folder elsewhere, what is beside it, then the storages
  expect(listed.options.map((o: Json) => o.label)).toEqual([
    "Far Files/mine",
    "notes/base",
    "other",
    "Far Files",
  ]);
  expect(listed.value).toBe("resource://far-files/mine");
  const first = dialog().id;
  await answer({ listed: listed.value, other: "Far Files/none" });
  await tab.until(() => dialog() && dialog().id !== first);
  expect(dialog().problem).toBe("There is no folder /far-files/none");
  await answer({ listed: listed.value, other: "Far Files/mine" });
  const { surfaceId } = (await asked) as { surfaceId: string };
  await tab.until(() => !!(tab.model(surfaceId) as Json)?.right);
  expect(tab.model(surfaceId)).toMatchObject({
    left: `${N}/mine`,
    right: "resource://far-files/mine",
  });
});
