// A version of a repository as a folder beside it (statewalker-platform#831): its files are the
// commit's, as the git CLI says; nobody writes in it, nor sees more in it than in the repository.

import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { Subscriber } from "@statewalker/core.host/testing";
import compare from "@statewalker/fragment.compare";
import { ReadSide } from "@statewalker/fragment.compare/api";
import {
  Delete,
  EditMount,
  FileActionsFor,
  FilesInfo,
  FindFiles,
  ListFiles,
  ListStorageTypes,
  Mount,
  OpenFile,
  Projects,
  ReadFile,
  Rename,
  Unmount,
  WriteFile,
} from "@statewalker/system.files/api";
import { expect, test, vi } from "vitest";
import { CloseVersion, Commit, GetStatus, Init, OpenVersion } from "../src/api.js";
import { UNUSED } from "../src/version-folders.js";
import { RT, start } from "./app.js";
import { folder, git, put } from "./cli.js";

type Opened = { uri: string; name: string; id: string };
type Listed = { entries: { uri: string; name: string; kind: string; size?: number }[] };

/** Two commits, and a change on top. */
function repository(dir = folder()) {
  git(dir, "init", "-q", "-b", "main");
  put(dir, "a.md", "one\n");
  put(dir, "docs/deep/b #1.md", "old\n");
  put(dir, "gone.md", "gone\n");
  put(dir, "secret/key.txt", "old key\n");
  symlinkSync("a.md", join(dir, "link.md"));
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "first\n\nmore");
  git(dir, "tag", "-a", "v1", "-m", "v1");
  put(dir, "a.md", "two\n");
  rmSync(join(dir, "gone.md"));
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "second");
  put(dir, "a.md", "three\n");
  return { dir, first: git(dir, "rev-parse", "HEAD~1").trim() };
}
const onDisk = (root: string, name = "doc") => ({ name, files: { backend: "node", root } });
const mounts = async (h: Awaited<ReturnType<typeof start>>, who = h.alice) =>
  (await h.ok<Listed>(who, ListFiles, {})).entries.map((e) => e.uri);
/** The versions mounted, wherever they are. */
const gitMounts = async (h: Awaited<ReturnType<typeof start>>) => {
  const { value } = await h.call<{ mounts: { mountPoint?: string; shows?: object }[] }>(
    h.alice,
    "describe",
    [],
  );
  return value?.mounts.filter((m) => m.shows).map((m) => `resource://${m.mountPoint}`);
};

test("a commit, a branch or a tag opens as a folder beside the repository's, with that commit's files", async () => {
  const { dir, first } = repository();
  const at = await start([onDisk(dir)]);
  const { alice, ok, run } = at;
  const short = first.slice(0, 7);
  const opened = await ok<Opened>(alice, OpenVersion, { project: "doc", version: short });
  expect(opened).toEqual({ uri: `resource://doc-${short}`, name: `doc-${short}`, id: first });
  expect(await mounts(at)).toEqual(["resource://doc", opened.uri]);

  const list = async (uri: string) => (await ok<Listed>(alice, ListFiles, { uri })).entries;
  const names = (await list(opened.uri)).map((e) => `${e.name}:${e.kind}`);
  expect(names).toEqual([
    "a.md:file",
    "docs:directory",
    "gone.md:file",
    "link.md:file",
    "secret:directory",
  ]);
  const read = async (path: string) =>
    (await ok<{ text: string }>(alice, ReadFile, { uri: `${opened.uri}/${path}` })).text;
  expect(await read("a.md")).toBe("one\n");
  // its editor lets nobody type: nothing can be written there
  const tab = new Subscriber("alice", await at.h.connectWith(alice, RT));
  const locked = async (uri: string) => {
    const { surfaceId } = await ok<{ surfaceId: string }>(alice, OpenFile, { path: uri });
    await tab.until(() => tab.model(surfaceId)?.title);
    return (tab.model(surfaceId) as { locked?: boolean }).locked;
  };
  expect(await locked(`${opened.uri}/a.md`)).toBe(true);
  expect(await locked("resource://doc/a.md")).toBe(false);
  expect(await read("gone.md")).toBe("gone\n");
  const [deep] = await list(`${opened.uri}/docs/deep`);
  expect(deep).toMatchObject({ uri: `${opened.uri}/docs/deep/b %231.md`, size: 4 });
  expect(await read("docs/deep/b %231.md")).toBe("old\n");
  // the folder itself stays as it is
  expect((await ok<{ text: string }>(alice, ReadFile, { uri: "resource://doc/a.md" })).text).toBe(
    "three\n",
  );
  expect(git(dir, "status", "--short")).toBe(" M a.md\n");

  // the tag is the same commit: the same folder; the branch is another
  expect(await ok<Opened>(alice, OpenVersion, { project: "doc", version: "v1" })).toEqual(opened);
  const main = await ok<Opened>(alice, OpenVersion, { project: "doc", version: "main" });
  expect(main.id).toBe(git(dir, "rev-parse", "main").trim());
  expect((await ok<{ text: string }>(alice, ReadFile, { uri: `${main.uri}/a.md` })).text).toBe(
    "two\n",
  );

  const none = await run(alice, OpenVersion, { project: "doc", version: "nothing" });
  expect(none.code).toBe("unknown-version");

  await ok(alice, CloseVersion, { uri: `${opened.uri}/a.md` });
  expect(await mounts(at)).toEqual(["resource://doc", main.uri]);
  expect((await run(alice, CloseVersion, { uri: "resource://doc" })).code).toBe("not-a-version");
});

test("nobody writes in a version, the owner neither", async () => {
  const { dir } = repository();
  const { alice, ok, run } = await start([onDisk(dir)]);
  const { uri } = await ok<Opened>(alice, OpenVersion, { project: "doc", version: "v1" });
  const refused = await run(alice, WriteFile, { uri: `${uri}/new.md`, text: "x" });
  expect(refused.status).toBe(403);
  const list = await ok<Listed>(alice, ListFiles, { uri });
  expect(list.entries.some((e) => e.name === "new.md")).toBe(false);
});

test("a version shows a member no more than the repository's folder does", async () => {
  const { dir } = repository();
  const at = await start([onDisk(dir)]);
  const { h, alice, bob, agent, ok, run } = at;
  await h.api("runtime", RT, "setRules", [
    { path: "resource://doc/secret", mode: "hidden", user: "bob" },
  ]);
  // an editor opens one, though only an owner changes the mounts where path rules are
  const { uri } = await ok<Opened>(bob, OpenVersion, { project: "doc", version: "v1" });
  const names = async (who: string) =>
    (await ok<Listed>(who, ListFiles, { uri })).entries.map((e) => e.name);
  expect(await names(bob)).toEqual(["a.md", "docs", "gone.md", "link.md"]);
  expect((await run(bob, ReadFile, { uri: `${uri}/secret/key.txt` })).status).toBe(404);
  expect(await names(alice)).toContain("secret");
  // agents see no `.git`: nor what is read from it
  expect((await run(agent, ListFiles, { uri })).status).toBe(404);
  expect((await run(agent, OpenVersion, { project: "doc", version: "v1" })).status).toBe(404);
  await h.api("runtime", RT, "setRules", [
    { path: "resource://doc/.git", mode: "hidden", user: "bob" },
  ]);
  expect((await run(bob, ReadFile, { uri: `${uri}/a.md` })).status).toBe(404);
  expect((await run(bob, CloseVersion, { uri })).status).toBe(404);
  // the runtime tells of its mounts: not of what the commit says
  await ok(alice, FilesInfo, { uris: [uri] });
  const told = JSON.stringify((await at.call(bob, "describe", [])).value);
  expect(told).toContain("git-version");
  expect(told).not.toMatch(/first|Cli/);
  await ok(alice, CloseVersion, { uri });
});

test("an unmount that is refused leaves the versions open", async () => {
  const { dir } = repository();
  const at = await start(["p"]);
  const { alice, bob, ok, run } = at;
  await ok(alice, Mount, { name: "doc", backend: "node", root: dir });
  const { uri } = await ok<Opened>(alice, OpenVersion, { project: "doc", version: "v1" });
  expect((await run(bob, Unmount, { name: "doc", confirm: false })).status).toBe(403);
  expect(await mounts(at)).toContain(uri);
  await ok(alice, Unmount, { name: "doc", confirm: false });
  expect(await mounts(at)).toEqual(["resource://p"]);
});

test("the versions of a repository in a folder go when it, or one above it, is moved or deleted", async () => {
  const top = folder();
  for (const name of ["work/site", "other"]) {
    mkdirSync(join(top, name), { recursive: true });
    repository(join(top, name));
  }
  const at = await start([onDisk(top, "p")]);
  const { alice, ok } = at;
  const open = (project: string) => ok<Opened>(alice, OpenVersion, { project, version: "v1" });
  const site = await open("resource://p/work/site");
  const other = await open("resource://p/other");
  await ok(alice, WriteFile, { uri: "resource://p/work/site/a.md", text: "four\n" });
  await ok(alice, Rename, { uri: "resource://p/work", name: "moved" });
  await vi.waitFor(async () => expect(await gitMounts(at)).toEqual([other.uri]));
  expect(site.uri).not.toBe(other.uri);
  await open("resource://p/moved/site");
  await ok(alice, Delete, { uri: "resource://p/other", confirm: false });
  await vi.waitFor(async () => expect(await gitMounts(at)).toHaveLength(1));
});

test("a repository in a folder has its versions beside that folder", async () => {
  const top = folder();
  const { dir } = repository();
  put(top, "work/readme.md", "top\n");
  execFileSync("cp", ["-r", dir, join(top, "work/site")]);
  const at = await start([onDisk(top, "p")]);
  const { alice, ok } = at;
  const { uri, name } = await ok<Opened>(alice, OpenVersion, {
    project: "resource://p/work/site",
    version: "v1",
  });
  expect(uri).toMatch(/^resource:\/\/p\/work\/site-[0-9a-f]{7}$/);
  expect(name).toBe(uri.split("/").pop());
  expect((await ok<{ text: string }>(alice, ReadFile, { uri: `${uri}/a.md` })).text).toBe("one\n");
});

test("a version is no project of its own, and is not searched beside its folder", async () => {
  const dir = folder();
  put(dir, ".project/manifest.json", '{"name":"Site"}');
  const { dir: _ } = repository(dir);
  const at = await start([onDisk(dir)]);
  const { alice, ok, run } = at;
  const { uri } = await ok<Opened>(alice, OpenVersion, { project: "doc", version: "v1" });
  const { projects } = await ok<{ projects: { uri: string }[] }>(alice, Projects, {});
  expect(projects.map((p) => p.uri)).toEqual(["resource://doc"]);
  const found = await ok<{ projects: { uri: string }[] }>(alice, FindFiles, {});
  expect(found.projects.map((p) => p.uri)).toEqual(["resource://doc"]);
  const { types } = await ok<{ types: { id: string }[] }>(alice, ListStorageTypes, {});
  expect(types.map((t) => t.id)).not.toContain("git-version");
  expect((await run(alice, GetStatus, { project: uri })).code).toBe("not-a-repository");
});

test("the explorer says which commit it is, closes it and compares its files with the present ones", async () => {
  const { dir, first } = repository();
  const { alice, ok } = await start([onDisk(dir)], [compare]);
  const { uri } = await ok<Opened>(alice, OpenVersion, { project: "doc", version: "v1" });
  type Info = { files: { marks?: { lines: { value?: string }[]; actions: object[] }[] }[] };
  const info = await ok<Info>(alice, FilesInfo, { uris: [uri] });
  const [mark] = info.files[0]?.marks ?? [];
  expect(mark?.lines.map((l) => l.value)).toEqual([first, "first", "Cli", undefined]);
  expect(mark?.actions).toMatchObject([{ command: CloseVersion.id, args: { uri } }]);
  type Actions = { actions: { command: string; args: { before: object; after: object } }[] };
  const { actions } = await ok<Actions>(alice, FileActionsFor, { uris: [`${uri}/a.md`] });
  const [its] = actions;
  expect(its?.args.after).toEqual({ uri: "resource://doc/a.md" });
  expect(await ok(alice, ReadSide, { side: its?.args.before as object })).toMatchObject({
    text: "one\n",
  });
});

test("versions go with their repository's mount, and not into an export", async () => {
  const { dir } = repository();
  const at = await start([onDisk(dir), "notes"]);
  const { h, alice, ok } = at;
  await ok(alice, OpenVersion, { project: "doc", version: "v1" });
  const exported = await h.api("runtime", RT, "exportRuntime");
  expect(JSON.stringify(exported)).not.toContain("git-version");
  await ok(alice, EditMount, { name: "doc", mountPoint: "docs" });
  expect((await mounts(at)).sort()).toEqual(["resource://docs", "resource://notes"]);
  await ok(alice, OpenVersion, { project: "doc", version: "v1" });
  await ok(alice, Unmount, { name: "doc", confirm: false });
  expect(await mounts(at)).toEqual(["resource://notes"]);
});

test("a version nobody read for a day is closed; one that is read stays", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    const { dir } = repository();
    const at = await start([onDisk(dir)]);
    const { h, ok } = at;
    let { alice } = at;
    const later = async () => {
      vi.setSystemTime(Date.now() + UNUSED * 0.7);
      alice = await h.login("alice");
      at.alice = alice;
    };
    const v1 = await ok<Opened>(alice, OpenVersion, { project: "doc", version: "v1" });
    const main = await ok<Opened>(alice, OpenVersion, { project: "doc", version: "main" });
    await later();
    await ok(alice, ReadFile, { uri: `${main.uri}/a.md` });
    await later();
    // whatever opens the Git view or a version looks after them
    const again = await ok<Opened>(alice, OpenVersion, { project: "doc", version: "main" });
    expect(again.uri).toBe(main.uri);
    expect(await mounts(at)).toEqual(["resource://doc", main.uri]);
    expect(v1.uri).not.toBe(main.uri);
  } finally {
    vi.useRealTimers();
  }
});

test("a repository the runtime stores: a version stays as it was while the files go on", async () => {
  const { alice, ok } = await start(["p"]);
  await ok(alice, Init, { project: "p" });
  await ok(alice, WriteFile, { uri: "resource://p/a.md", text: "one" });
  const { id } = await ok<{ id: string }>(alice, Commit, { project: "p", message: "first" });
  const { uri } = await ok<Opened>(alice, OpenVersion, { project: "p", version: id });
  await ok(alice, WriteFile, { uri: "resource://p/a.md", text: "two" });
  await ok(alice, Commit, { project: "p", message: "second" });
  expect((await ok<{ text: string }>(alice, ReadFile, { uri: `${uri}/a.md` })).text).toBe("one");
});

test("looking after the versions sets no interval, which would keep the runtime awake", async () => {
  const real = globalThis.setInterval;
  let ours = 0;
  const timers = vi.spyOn(globalThis, "setInterval").mockImplementation(((
    ...args: Parameters<typeof setInterval>
  ) => {
    if (/version-folders\.(ts|js)/.test(String(new Error().stack).replace(/\S*tests\/\S*/g, "")))
      ours++;
    return real(...args);
  }) as typeof setInterval);
  try {
    const { dir } = repository();
    const { alice, ok } = await start([onDisk(dir)]);
    await ok<Opened>(alice, OpenVersion, { project: "doc", version: "v1" });
    expect(ours).toBe(0);
  } finally {
    timers.mockRestore();
  }
});
