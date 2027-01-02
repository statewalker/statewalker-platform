// A repository in a folder of the person's computer, which their page keeps: Chrome lets no page
// write in its `.git`, so the workspace keeps the history, and git works on both as on one folder.
// What git refuses otherwise is told in words the person can act on.

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { servePageFiles } from "@statewalker/core.host/page";
import { Subscriber } from "@statewalker/core.host/testing";
import { StorageError } from "@statewalker/core.sdk";
import {
  ConfigureMount,
  Delete,
  type FileInfoEntry,
  FilesInfo,
  ListTrash,
  MountStorage,
  MoveTo,
  Rename,
  RestoreFromTrash,
  Unmount,
} from "@statewalker/system.files/api";
import { dialogsView, ShowWorkbench, WORKBENCH_VIEW } from "@statewalker/system.workbench/api";
import type { FilesApi } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { NodeFilesApi } from "@statewalker/webrun-files-node";
import { expect, test } from "vitest";
import { Commit, Discard, ExportBundle, GetStatus, ImportBundle, Init, Log } from "../src/api.js";
import { RT, start } from "./app.js";
import { git, folder as made, put } from "./cli.js";

/** The page's folder, whose `.git` refuses every write as `DirectoryFiles` does. */
class Picked extends MemFilesApi {
  /** Written by another program for a while. */
  open = false;
  #check(path: string) {
    if (!this.open && /(^|\/)\.git(\/|$)/.test(path))
      throw new StorageError("protected", "Not in a .git folder");
  }
  override async mkdir(path: string) {
    if (await this.exists(path)) return;
    this.#check(path);
    return super.mkdir(path);
  }
  override async write(...args: Parameters<MemFilesApi["write"]>) {
    this.#check(args[0]);
    return super.write(...args);
  }
}

async function copy(from: FilesApi, at: string, to: FilesApi, into: string) {
  await to.mkdir(into);
  for await (const { kind, name, path } of from.list(at))
    if (kind === "directory") await copy(from, path, to, `${into}/${name}`);
    else await to.write(`${into}/${name}`, from.read(path));
}

const PICKED = { name: "sandbox", files: { backend: "page-local", handle: "h1" } };
const NOTES = "resource://sandbox/notes";
const bytes = (text: string) => [new TextEncoder().encode(text)];

/** An application with a picked folder mounted, `/notes/a.md` in it. */
async function picked(...more: string[]) {
  const app = await start([PICKED, ...more]);
  const folder = new Picked();
  await folder.write("/notes/a.md", bytes("one"));
  /** What the page has for other handles than the first one's. */
  const shown = new Map<string, Picked>();
  servePageFiles(
    app.h.connect(RT, "storage") as never,
    async ({ handle }) => shown.get(String(handle)) ?? folder,
  );
  const subjects = async (project: string) =>
    (await app.ok<{ commits: { message: string }[] }>(app.alice, Log, { project })).commits.map(
      (c) => c.message.trim(),
    );
  const textOf = async (path: string) => {
    const parts: Uint8Array[] = [];
    for await (const part of folder.read(path)) parts.push(part);
    return Buffer.concat(parts).toString();
  };
  return { ...app, folder, shown, subjects, textOf };
}

test("git in a picked folder: the workspace keeps the history, the folder gets no .git", async () => {
  const { run, ok: value, alice, folder, subjects, textOf } = await picked();
  expect(await run(alice, GetStatus, { project: NOTES })).toMatchObject({
    code: "not-a-repository",
  });
  expect(await value(alice, Init, { project: NOTES })).toMatchObject({ created: true });
  expect(await value(alice, Init, { project: NOTES })).toMatchObject({ created: false });
  await value(alice, Commit, { project: NOTES, message: "first" });
  expect(await value(alice, GetStatus, { project: NOTES })).toMatchObject({ clean: true });
  await folder.write("/notes/a.md", bytes("two, longer"));
  expect(await value(alice, GetStatus, { project: NOTES })).toMatchObject({
    clean: false,
    entries: [{ path: "a.md", state: "modified" }],
  });
  // the files panels mark it, as in any repository
  const seen = async () => {
    const uris = [`${NOTES}/a.md`];
    const { files } = await value<{ files: FileInfoEntry[] }>(alice, FilesInfo, { uris });
    return files[0]?.statuses[0]?.word;
  };
  await expect.poll(seen, { timeout: 15_000 }).toBe("Changed");
  await value(alice, Discard, { project: NOTES, paths: ["a.md"], confirm: false });
  expect(await textOf("/notes/a.md")).toBe("one");
  expect(await subjects(NOTES)).toEqual(["first"]);
  expect(await folder.exists("/notes/.git")).toBe(false);
  // another folder of the same storage has none
  expect(await run(alice, GetStatus, { project: "sandbox" })).toMatchObject({
    code: "not-a-repository",
  });
}, 60_000);

test("the history kept for a folder follows its rename, and one in it", async () => {
  const { run, ok: value, alice, folder, subjects } = await picked();
  await folder.write("/notes/deep/b.md", bytes("b"));
  await value(alice, Init, { project: `${NOTES}/deep` });
  await value(alice, Commit, { project: `${NOTES}/deep`, message: "deep" });
  await value(alice, Init, { project: NOTES });
  await value(alice, Commit, { project: NOTES, message: "first" });
  await value(alice, Rename, { uri: NOTES, name: "papers" });
  expect(await subjects("resource://sandbox/papers")).toEqual(["first"]);
  expect(await subjects("resource://sandbox/papers/deep")).toEqual(["deep"]);
  expect(await value(alice, GetStatus, { project: "resource://sandbox/papers" })).toMatchObject({
    clean: true,
  });
  await folder.write("/notes/new.md", bytes("new"));
  expect(await run(alice, GetStatus, { project: NOTES })).toMatchObject({
    code: "not-a-repository",
  });
}, 60_000);

test("files operations see the kept history in its folder, as in any storage", async () => {
  const { run, ok: value, alice, bob, folder, subjects, h } = await picked("p");
  const at = (name: string) => `resource://sandbox/${name}`;
  const repository = async (name: string) => {
    await folder.write(`/${name}/${name}.md`, bytes(name));
    await value(alice, Init, { project: at(name) });
    await value(alice, Commit, { project: at(name), message: name });
  };
  await repository("notes");
  await repository("drafts");
  // the trash holds it, whatever takes its folder's place meanwhile
  await value(alice, Delete, { uri: at("notes"), confirm: false });
  await value(alice, Rename, { uri: at("drafts"), name: "notes" });
  expect(await subjects(NOTES)).toEqual(["drafts"]);
  await value(alice, Rename, { uri: NOTES, name: "drafts" });
  const { entries } = await value<{ entries: { ref: string }[] }>(alice, ListTrash, {});
  await value(alice, RestoreFromTrash, { refs: entries.map((e) => e.ref) });
  expect(await subjects(NOTES)).toEqual(["notes"]);
  // a rule for its `.git` holds the folder in its place
  const rules = [{ path: "resource://sandbox/notes/.git", mode: "hidden", user: "bob" }];
  await h.api("runtime", RT, "setRules", rules);
  expect((await run(bob, Log, { project: NOTES })).status).toBe(404);
  expect((await run(bob, Rename, { uri: NOTES, name: "papers" })).status).toBe(403);
  await h.api("runtime", RT, "setRules", []);
  // a repository in another is its own
  await value(alice, Init, { project: "sandbox" });
  await folder.write("/drafts/wip.md", bytes("wip"));
  await run(alice, Discard, { project: "sandbox", paths: ["drafts"], confirm: false });
  expect(await folder.exists("/drafts/wip.md")).toBe(true);
  // and moves to another storage whole
  await value(alice, MoveTo, { from: [NOTES], to: "resource://p" });
  expect(await subjects("resource://p/notes")).toEqual(["notes"]);
}, 60_000);

test("a bundle takes the kept history out, and brings one into a picked folder", async () => {
  const { ok: value, run, alice, folder, subjects, textOf } = await picked("p");
  await value(alice, Init, { project: NOTES });
  await value(alice, Commit, { project: NOTES, message: "first" });
  await value(alice, ExportBundle, { project: NOTES, file: "resource://p/notes.bundle" });
  await folder.mkdir("/copy");
  const into = { project: "resource://sandbox/copy" };
  // a file that is no bundle leaves no repository
  await value(alice, { id: "system.files/write" }, { uri: "resource://p/bad.bundle", text: "no" });
  expect(
    (await run(alice, ImportBundle, { ...into, file: "resource://p/bad.bundle" })).status,
  ).toBe(422);
  expect(await run(alice, GetStatus, into)).toMatchObject({ code: "not-a-repository" });
  await value(alice, ImportBundle, { ...into, file: "resource://p/notes.bundle" });
  expect(await subjects(into.project)).toEqual(["first"]);
  expect(await textOf("/copy/a.md")).toBe("one");
}, 60_000);

test("a folder that no page holds spoils no mark of the others", async () => {
  const app = await start([PICKED, "p"]);
  await app.ok(app.alice, Init, { project: "p" });
  const marks = async () => {
    const uris = ["resource://p", "resource://sandbox"];
    const { files } = await app.ok<{ files: FileInfoEntry[] }>(app.alice, FilesInfo, { uris });
    return files.map((f) => f.marks?.map((m) => m.text));
  };
  await expect.poll(marks, { timeout: 15_000 }).toMatchObject([["main"]]);
}, 60_000);

test("an export of the runtime carries the history, and an import brings it back", async () => {
  const { ok: value, alice, folder, h } = await picked();
  await value(alice, Init, { project: NOTES });
  await value(alice, Commit, { project: NOTES, message: "first" });
  const bundle = await h.api("runtime", RT, "exportRuntime", { data: true });
  const copy = "alice/copy";
  await h.api("runtime", copy, "importRuntime", { id: copy, owner: "alice", bundle });
  servePageFiles(h.connect(copy, "storage") as never, async () => folder);
  const reply = await h.fetch(
    new Request("http://local/api/runtime/run", {
      method: "POST",
      headers: { authorization: `Bearer ${alice}` },
      body: JSON.stringify({ name: copy, args: [Log.id, { project: NOTES }] }),
    }),
  );
  expect(await reply.json()).toMatchObject({ value: { commits: [{ message: "first\n" }] } });
}, 60_000);

test("a repository made on the computer is read there, and a write in it says why not", async () => {
  const dir = made();
  put(dir, "a.md", "one");
  git(dir, "init", "-q", "-b", "main");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "made outside");
  const { run, ok: value, alice, folder, subjects } = await picked();
  folder.open = true;
  await copy(new NodeFilesApi({ rootDir: dir }), "/", folder, "/made");
  folder.open = false;
  const there = { project: "resource://sandbox/made" };
  expect(await subjects(there.project)).toEqual(["made outside"]);
  expect(await value(alice, GetStatus, there)).toMatchObject({ clean: true });
  await folder.write("/made/a.md", bytes("two, longer"));
  expect(await value(alice, GetStatus, there)).toMatchObject({
    entries: [{ path: "a.md", state: "modified" }],
  });
  expect(await value(alice, Init, there)).toMatchObject({ created: false });
  const reply = await run(alice, Commit, { ...there, message: "second" });
  expect(reply).toMatchObject({ status: 422, code: "storage-refused" });
  expect(reply.error).toContain("does not let a page write in a .git folder");
  // a folder that the browser can't move with its .git stays, and the answer says why
  folder.move = async () => {
    throw new StorageError("protected", "Not in a .git folder");
  };
  for (const [command, args] of [
    [Rename, { uri: there.project, name: "other" }],
    [Delete, { uri: there.project, confirm: false }],
  ] as const)
    expect(await run(alice, command, args)).toMatchObject({ status: 422, code: "storage-refused" });
  expect(await subjects(there.project)).toEqual(["made outside"]);
  expect(await value(alice, ListTrash, {})).toMatchObject({ entries: [] });
}, 60_000);

test("git init that the host's file system refuses keeps the host's paths to itself", async () => {
  const dir = mkdtempSync(join(tmpdir(), "git-refused-"));
  writeFileSync(join(dir, ".git"), "not a folder");
  const app = await start([{ name: "p", files: { backend: "node", root: dir } }]);
  const reply = await app.run(app.bob, Init, { project: "p" });
  expect(reply).toMatchObject({ status: 422, code: "refused" });
  expect(JSON.stringify(reply)).not.toContain(dir);
}, 60_000);

test("git init that git refuses tells git's reason", async () => {
  const app = await start(["p"]);
  const reply = await app.run(app.alice, Init, { project: "p", branch: "no good" });
  expect(reply).toMatchObject({ status: 422, code: "refused" });
  expect(reply.error).toContain("no good");
}, 60_000);

test("a folder picked again by a browser that forgot it gets its history back, when its person says so", async () => {
  const { ok: value, run, alice, folder, shown, subjects, h } = await picked();
  await folder.write("/notes/b.md", bytes("b"));
  await folder.write("/c.md", bytes("c"));
  await value(alice, Init, { project: NOTES });
  await value(alice, Commit, { project: NOTES, message: "first" });
  await value(alice, Init, { project: "sandbox" });
  await value(alice, Commit, { project: "sandbox", message: "top" });

  const tab = new Subscriber("tab", await h.connectWith(alice, RT));
  await value(alice, ShowWorkbench, {});
  const mine = dialogsView("alice");
  // biome-ignore lint/suspicious/noExplicitAny: a view's model is any JSON
  const dialogIn = (view: string) => (tab.model(view) as any)?.dialog;
  const answers = async (title: string, choice: string, view = mine, values = {}) => {
    await tab.until(() => dialogIn(view)?.title === title);
    const { id, message } = dialogIn(view);
    await tab.act(view, "answer", { id, choice, values });
    await tab.until(() => dialogIn(view)?.id !== id);
    return message as string;
  };
  const mount = (token: string, name: string, handle: string) =>
    run(token, MountStorage, { type: "folder", name, title: name, values: { handle } });

  // the workspace learns how it is called
  await value(alice, ConfigureMount, { name: "sandbox", title: "sandbox" });
  // unmounted: the person is told that it stays
  const unmounted = run(alice, Unmount, { name: "sandbox" });
  expect(await answers("Unmount sandbox?", "unmount", WORKBENCH_VIEW)).toContain(
    "git history stays",
  );
  expect(await unmounted).toMatchObject({ status: 200 });

  // another folder with the same name in it, and other files
  const other = new Picked();
  await other.write("/notes/z.md", bytes("z"));
  shown.set("h3", other);
  expect(await mount(alice, "other", "h3")).toMatchObject({ status: 200 });
  expect(dialogIn(mine) ?? null).toBeNull();

  // nearer by its use, farther by its files
  const near = new Picked();
  await near.write("/c.md", bytes("c"));
  await near.write("/d.md", bytes("d"));
  shown.set("h5", near);
  await mount(alice, "near", "h5");
  await value(alice, Init, { project: "near" });
  await value(alice, Commit, { project: "near", message: "of another" });

  // values given: nobody is waited for; then the form, declined, and again, taken
  expect(await mount(alice, "again", "h4")).toMatchObject({ status: 200 });
  const notes = () => JSON.stringify(tab.model(mine));
  await expect.poll(notes).toContain("keeps the git history of a folder with the files of again");
  const configured = async (choice: string) => {
    const done = run(alice, ConfigureMount, { name: "again" });
    const values = { title: "again", mountPoint: "/again", "parameter.handle": "h4" };
    await answers("Configure again", "ok", mine, values);
    const said = await answers("Bring back the git history?", choice);
    expect(await done).toMatchObject({ status: 200 });
    return said;
  };
  expect(await configured("cancel")).toMatch(/\nsandbox\/notes \(\d{4}-\d\d-\d\d\)/);
  expect(await run(alice, GetStatus, { project: "again" })).toMatchObject({
    code: "not-a-repository",
  });
  await configured("ok");
  expect(await subjects("again")).toEqual(["top"]);
  expect(await subjects("resource://again/notes")).toEqual(["first"]);
  await value(alice, Commit, { project: "again", message: "next", amend: true });
  // the same key as before: nothing is asked
  expect(await mount(alice, "before", "h1")).toMatchObject({ status: 200 });
  expect(await subjects("before")).toEqual(["top"]);
}, 90_000);
