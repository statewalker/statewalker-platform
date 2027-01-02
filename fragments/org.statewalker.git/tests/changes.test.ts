// Staging, discarding, amending, merging and resolving through the runtime (platform#806), each
// checked by the git CLI on the same folder.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Subscriber } from "@statewalker/core.host/testing";
import { dialogsView, ShowWorkbench } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import {
  AbortMerge,
  Commit,
  DeleteBranch,
  Discard,
  GetStatus,
  Ignore,
  ListCommitFiles,
  Merge,
  Resolve,
  Stage,
  type Status,
  Unstage,
} from "../src/api.js";
import { RT, start } from "./app.js";
import { folder, git, put } from "./cli.js";

// biome-ignore lint/suspicious/noExplicitAny: a view's model is any JSON
type Json = any;

const onDisk = (dir: string) => ({ name: "p", files: { backend: "node", root: dir } });
const P = { project: "p" };

function repository() {
  const dir = folder();
  git(dir, "init", "-q", "-b", "main");
  for (const name of ["a.txt", "b.txt", "docs/c.txt"])
    put(dir, name, name === "docs/c.txt" ? "c\n" : "one\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "first");
  return dir;
}
const short = (dir: string) => git(dir, "status", "--short").trimEnd().split("\n");
const read = (dir: string, path: string) => readFileSync(join(dir, path), "utf8");

test("changes are staged and unstaged, and a commit of what is staged leaves the rest", async () => {
  const dir = repository();
  put(dir, "a.txt", "two\n");
  put(dir, "b.txt", "two\n");
  put(dir, "new.txt", "new\n");
  const { alice, ok } = await start([onDisk(dir)]);
  await ok(alice, Stage, { ...P, paths: ["a.txt", "new.txt"] });
  put(dir, "a.txt", "three\n");
  expect(short(dir)).toEqual(["MM a.txt", " M b.txt", "A  new.txt"]);
  expect((await ok<Status>(alice, GetStatus, P)).entries).toEqual([
    { path: "a.txt", state: "changed", staged: "M", unstaged: "M" },
    { path: "b.txt", state: "modified", unstaged: "M" },
    { path: "new.txt", state: "added", staged: "A" },
  ]);
  await ok(alice, Unstage, { ...P, paths: ["new.txt"] });
  expect(short(dir)).toEqual(["MM a.txt", " M b.txt", "?? new.txt"]);
  await ok(alice, Commit, { ...P, message: "staged", staged: true });
  expect(git(dir, "show", "HEAD:a.txt")).toBe("two\n");
  expect(short(dir)).toEqual([" M a.txt", " M b.txt", "?? new.txt"]);
  await ok(alice, Stage, P);
  expect(short(dir)).toEqual(["M  a.txt", "M  b.txt", "A  new.txt"]);
  await ok(alice, Unstage, P);
  expect(short(dir)).toEqual([" M a.txt", " M b.txt", "?? new.txt"]);
});

test("a commit is amended: its message and what is staged, its author and place kept", async () => {
  const dir = repository();
  put(dir, "b.txt", "two\n");
  put(dir, "a.txt", "two\n");
  const { alice, ok } = await start([onDisk(dir)]);
  await ok(alice, Stage, { ...P, paths: ["a.txt"] });
  await ok(alice, Commit, { ...P, message: "better", staged: true, amend: true });
  expect(git(dir, "log", "--format=%an %s").trim()).toBe("Cli better");
  expect(short(dir)).toEqual([" M b.txt"]);
});

test("discarding puts a tracked file back to what is staged, deletes a new one, and nothing else", async () => {
  const dir = repository();
  put(dir, "a.txt", "staged\n");
  git(dir, "add", "a.txt");
  put(dir, "a.txt", "lost\n");
  put(dir, "b.txt", "kept\n");
  put(dir, "new/x.txt", "x\n");
  put(dir, "new/y.txt", "y\n");
  git(dir, "rm", "-q", "--cached", "docs/c.txt");
  const { alice, ok } = await start([onDisk(dir)]);
  await ok(alice, Discard, { ...P, paths: ["a.txt", "new/x.txt"], confirm: false });
  expect(read(dir, "a.txt")).toBe("staged\n");
  expect(read(dir, "b.txt")).toBe("kept\n");
  expect(existsSync(join(dir, "new/x.txt"))).toBe(false);
  expect(existsSync(join(dir, "new/y.txt"))).toBe(true);
  await ok(alice, Discard, { ...P, paths: ["new"], confirm: false });
  expect(existsSync(join(dir, "new"))).toBe(false);
  // a staged change is not the working tree's: nothing to discard
  const { paths } = await ok<{ paths: string[] }>(alice, Discard, {
    ...P,
    paths: ["a.txt"],
    confirm: false,
  });
  expect(paths).toEqual([]);
  expect(short(dir)).toContain("M  a.txt");
});

/** main and side both changed a.txt; side deleted b.txt, which main changed. */
function diverged() {
  const dir = repository();
  git(dir, "switch", "-q", "-c", "side");
  put(dir, "a.txt", "side\n");
  git(dir, "rm", "-q", "b.txt");
  git(dir, "commit", "-q", "-am", "side");
  git(dir, "switch", "-q", "main");
  put(dir, "a.txt", "main\n");
  put(dir, "b.txt", "main\n");
  git(dir, "commit", "-q", "-am", "main");
  return dir;
}

test("a merge with conflicts names them, is resolved side by side and committed", async () => {
  const dir = diverged();
  const { alice, ok } = await start([onDisk(dir)]);
  const { conflicts } = await ok<{ conflicts: string[] }>(alice, Merge, { ...P, name: "side" });
  expect(conflicts).toEqual(["a.txt", "b.txt"]);
  const status = await ok<Status>(alice, GetStatus, P);
  expect(status.merging).toBe("side");
  expect(status.entries).toEqual([
    { path: "a.txt", state: "conflicting", staged: "U", unstaged: "U" },
    { path: "b.txt", state: "conflicting", staged: "U", unstaged: "D" },
  ]);
  await ok(alice, Resolve, { ...P, paths: ["a.txt"], side: "ours", confirm: false });
  expect(read(dir, "a.txt")).toBe("main\n");
  await ok(alice, Resolve, { ...P, paths: ["b.txt"], side: "theirs", confirm: false });
  expect(existsSync(join(dir, "b.txt"))).toBe(false);
  expect(short(dir)).toEqual(["D  b.txt"]);
  await ok(alice, Commit, { ...P, message: "merged", staged: true });
  expect(git(dir, "rev-list", "--parents", "-1", "HEAD").trim().split(" ")).toHaveLength(3);
  expect((await ok<Status>(alice, GetStatus, P)).merging).toBeUndefined();
  git(dir, "fsck", "--strict");
});

test("a conflict edited by hand is resolved by staging it; a merge is given up whole", async () => {
  const dir = diverged();
  const { alice, ok } = await start([onDisk(dir)]);
  await ok(alice, Merge, { ...P, name: "side" });
  expect(read(dir, "a.txt")).toContain("<<<<<<<");
  put(dir, "a.txt", "both\n");
  await ok(alice, Stage, { ...P, paths: ["a.txt"] });
  expect(short(dir)).toEqual(["M  a.txt", "UD b.txt"]);
  await ok(alice, AbortMerge, { ...P, confirm: false });
  expect(git(dir, "status", "--short")).toBe("");
  expect(read(dir, "a.txt")).toBe("main\n");
});

test("a file that still holds conflict marks is staged from a page only once its member says so", async () => {
  const dir = diverged();
  const { h, alice, ok } = await start([onDisk(dir)]);
  const tab = new Subscriber("alice", await h.connectWith(alice, RT));
  const dialog = () => (tab.model(dialogsView("alice")) as Json)?.dialog;
  const stage = async (choice: string) => {
    const staged = ok(alice, Stage, { ...P, paths: ["a.txt"], ask: true });
    await tab.until(() => dialog());
    expect(dialog().title).toContain("a.txt");
    const { id } = dialog();
    await tab.act(dialogsView("alice"), "answer", { id, choice });
    await tab.until(() => !dialog());
    return staged;
  };
  await ok(alice, ShowWorkbench, {});
  await ok(alice, Merge, { ...P, name: "side" });
  expect(await stage("cancel")).toEqual({ paths: [] });
  expect(short(dir)).toContain("UU a.txt");
  expect(await stage("yes")).toEqual({ paths: ["a.txt"] });
  await ok(alice, AbortMerge, { ...P, confirm: false });
  // resolved by hand: nothing is asked
  await ok(alice, Merge, { ...P, name: "side" });
  put(dir, "a.txt", "both\n");
  expect(await ok(alice, Stage, { ...P, paths: ["a.txt"], ask: true })).toEqual({
    paths: ["a.txt"],
  });
}, 30_000);

test("a tracked file that .gitignore names since is staged, alone and beside a new one", async () => {
  const dir = repository();
  put(dir, ".gitignore", "a.txt\n");
  put(dir, "a.txt", "changed\n");
  put(dir, "n.txt", "new\n");
  const { alice, ok, run } = await start([onDisk(dir)]);
  await ok(alice, Stage, { ...P, paths: ["a.txt"] });
  await ok(alice, Unstage, { ...P, paths: ["a.txt"] });
  await ok(alice, Stage, { ...P, paths: ["a.txt", "n.txt"] });
  expect(short(dir)).toEqual(expect.arrayContaining(["M  a.txt", "A  n.txt"]));
  // one git was never given is still refused
  put(dir, ".gitignore", "a.txt\nsecret\n");
  put(dir, "secret", "s\n");
  const left = await run(alice, Stage, { ...P, paths: ["secret"] });
  expect(left.code).toBe("refused");
  // without git's advice for its command line
  expect(left.error).not.toContain("hint:");
});

test("a branch ahead is merged by moving the current one to it", async () => {
  const dir = repository();
  git(dir, "switch", "-q", "-c", "side");
  put(dir, "d.txt", "d\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "side");
  git(dir, "switch", "-q", "main");
  const { alice, ok } = await start([onDisk(dir)]);
  expect(await ok(alice, Merge, { ...P, name: "side" })).toEqual({
    status: "fast-forward",
    conflicts: [],
  });
  expect(git(dir, "rev-parse", "main")).toBe(git(dir, "rev-parse", "side"));
  expect(read(dir, "d.txt")).toBe("d\n");
});

test("the files of a commit, a first one's too, without those hidden from the caller", async () => {
  const dir = repository();
  put(dir, "a.txt", "two\n");
  git(dir, "rm", "-q", "b.txt");
  git(dir, "mv", "docs/c.txt", "docs/d.txt");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "second");
  const [second = "", first = ""] = git(dir, "log", "--format=%H").trim().split("\n");
  const { h, alice, bob, ok } = await start([onDisk(dir)]);
  await h.api("runtime", RT, "setRules", [
    { path: "resource://p/a.txt", mode: "hidden", user: "bob" },
  ]);
  expect(await ok(alice, ListCommitFiles, { ...P, id: second })).toEqual({
    files: [
      { path: "a.txt", change: "M" },
      { path: "b.txt", change: "D" },
      { path: "docs/d.txt", change: "R", from: "docs/c.txt" },
    ],
    parent: first,
  });
  expect(await ok(bob, ListCommitFiles, { ...P, id: first })).toEqual({
    files: [
      { path: "b.txt", change: "A" },
      { path: "docs/c.txt", change: "A" },
    ],
  });
});

test("what is ignored is written as git reads it, once", async () => {
  const dir = repository();
  put(dir, ".gitignore", "*.log");
  put(dir, "build/out.js", "1");
  put(dir, "[draft].txt", "1");
  put(dir, "d.txt", "1");
  const { alice, ok, statuses } = await (async () => {
    const t = await start([onDisk(dir)]);
    return { ...t, statuses: () => t.ok<Status>(t.alice, GetStatus, P) };
  })();
  await ok(alice, Ignore, { ...P, paths: ["build", "[draft].txt"] });
  await ok(alice, Ignore, { ...P, paths: ["build"] });
  expect(read(dir, ".gitignore")).toBe("*.log\n/build/\n/\\[draft].txt\n");
  expect(short(dir)).toEqual(["?? .gitignore", "?? d.txt"]);
  expect((await statuses()).entries.map((e) => e.path)).toEqual([".gitignore", "d.txt"]);
});

test("what loses changes asks first, unless told that the person agreed", async () => {
  const dir = repository();
  put(dir, "a.txt", "two\n");
  git(dir, "branch", "side");
  const { h, alice, ok, run } = await start([onDisk(dir)]);
  const discard = { ...P, paths: ["a.txt"] };
  // no page is open: nobody can say yes
  expect((await run(alice, Discard, discard)).error).toMatch(/Nobody is there to ask/);
  expect((await run(alice, DeleteBranch, { ...P, name: "side" })).error).toMatch(/Nobody/);
  const tab = new Subscriber("alice", await h.connectWith(alice, RT));
  const dialog = () => (tab.model(dialogsView("alice")) as Json)?.dialog;
  await ok(alice, ShowWorkbench, {});
  const kept = ok(alice, Discard, discard);
  await tab.until(() => dialog());
  await tab.act(dialogsView("alice"), "answer", { id: dialog().id, choice: "cancel" });
  expect(await kept).toEqual({ paths: [] });
  expect(short(dir)).toEqual([" M a.txt"]);
  await ok(alice, DeleteBranch, { ...P, name: "side", confirm: false });
  expect(git(dir, "branch", "--list", "side")).toBe("");
});

test("a member some entry is not writable to changes nothing", async () => {
  const dir = diverged();
  put(dir, "docs/c.txt", "two\n");
  const { h, bob, run } = await start([onDisk(dir)]);
  await h.api("runtime", RT, "setRules", [
    { path: "resource://p/a.txt", mode: "read", user: "bob" },
  ]);
  const paths = ["docs/c.txt"];
  for (const [command, args] of [
    [Stage, { paths }],
    [Unstage, { paths }],
    [Discard, { paths }],
    [Merge, { name: "side" }],
    [Resolve, { paths, side: "ours" }],
  ] as const)
    expect((await run(bob, command, { ...P, ...args })).status).toBe(403);
  expect(short(dir)).toEqual([" M docs/c.txt"]);
});

test("discarding a new folder keeps what git clean keeps: ignored files, repositories inside", async () => {
  const dir = repository();
  put(dir, ".gitignore", ".env\n");
  put(dir, "pkg/i.txt", "i\n");
  put(dir, "pkg/.env", "secret\n");
  put(dir, "lib/x.txt", "x\n");
  git(join(dir, "lib"), "init", "-q", "-b", "main");
  git(join(dir, "lib"), "add", ".");
  git(join(dir, "lib"), "commit", "-q", "-m", "not pushed");
  const { alice, ok, run } = await start([onDisk(dir)]);
  const { paths } = await ok<{ paths: string[] }>(alice, Discard, {
    ...P,
    paths: ["lib", "pkg"],
    confirm: false,
  });
  expect(paths).toEqual(["pkg/i.txt"]);
  expect(existsSync(join(dir, "pkg/i.txt"))).toBe(false);
  expect(read(dir, "pkg/.env")).toBe("secret\n");
  expect(git(join(dir, "lib"), "log", "--format=%s").trim()).toBe("not pushed");
  // alone, it is said
  const refused = await run(alice, Discard, { ...P, paths: ["lib/"], confirm: false });
  expect(refused.error).toMatch(/lib: a repository of its own/);
  expect(existsSync(join(dir, "lib/x.txt"))).toBe(true);
});

test("a merge is finished with what was resolved, and leaves the other changes", async () => {
  const dir = diverged();
  put(dir, "docs/c.txt", "being written\n");
  put(dir, "new.txt", "new\n");
  const { alice, ok } = await start([onDisk(dir)]);
  await ok(alice, Merge, { ...P, name: "side" });
  await ok(alice, Resolve, { ...P, paths: ["a.txt", "b.txt"], side: "ours", confirm: false });
  // (nothing staged differs from the last commit: it is a merge all the same)
  await ok(alice, Commit, { ...P, message: "merged", staged: true });
  expect(git(dir, "log", "-1", "--format=%p").trim().split(" ")).toHaveLength(2);
  expect(short(dir)).toEqual([" M docs/c.txt", "?? new.txt"]);
});
