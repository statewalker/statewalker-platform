// A project's history as one file (statewalker/statewalker-platform#814): git bundles exchanged
// with the git CLI both ways, whole and since a commit, and what an import never does: lose a
// commit of the project's own, or leave a part of a bundle it refused.

import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { Subscriber } from "@statewalker/core.host/testing";
import { FileActionsFor } from "@statewalker/system.files/api";
import { dialogsView } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { ExportBundle, ImportBundle, type Imported, ShowHistory } from "../src/api.js";
import { RT, start } from "./app.js";
import { folder, git, put } from "./cli.js";

type Exported = { file: string; size: number };
const FILE = "resource://out/p.bundle";
const none: Imported = { created: [], updated: [], diverged: [], kept: [] };

/** A repository of two commits on main, the first tagged v1, and a branch `topic`. */
function seeded() {
  const dir = folder();
  git(dir, "init", "-q", "-b", "main");
  put(dir, "a.txt", "one\n");
  put(dir, "docs/b.txt", "b\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "first");
  git(dir, "tag", "-a", "v1", "-m", "v1");
  git(dir, "branch", "topic");
  commit(dir, "a.txt", "two\n", "second");
  return dir;
}
function commit(dir: string, path: string, text: string, message: string) {
  put(dir, path, text);
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", message);
}
const tip = (dir: string, ref = "HEAD") => git(dir, "rev-parse", ref).trim();

/** The runtime with the project `p` at `dir`, and `out`, where the bundles lie. */
async function started(dir: string) {
  const out = folder("bundles-");
  const t = await start([
    { name: "p", files: { backend: "node", root: dir } },
    { name: "out", files: { backend: "node", root: out } },
  ]);
  const imports = async (file = FILE) =>
    (await t.ok<{ imported: Imported }>(t.alice, ImportBundle, { project: "p", file })).imported;
  return { ...t, out, bundle: `${out}/p.bundle`, imports };
}

test("an exported bundle is cloned by the CLI; one since a tag brings a clone what is new", async () => {
  const dir = seeded();
  const { alice, ok, out, bundle } = await started(dir);
  const { file, size } = await ok<Exported>(alice, ExportBundle, { project: "p", file: FILE });
  expect({ file, size }).toEqual({ file: FILE, size: readFileSync(bundle).length });
  expect(readdirSync(out)).toEqual(["p.bundle"]);
  const clone = folder();
  git(clone, "clone", "-q", bundle, ".");
  git(clone, "fsck", "--strict");
  expect(tip(clone)).toBe(tip(dir));
  expect(git(clone, "show", "origin/topic:a.txt")).toBe("one\n");
  expect(tip(clone, "v1")).toBe(tip(dir, "v1"));

  // only what is new since v1
  const since = "resource://out/since.bundle";
  await ok(alice, ExportBundle, { project: "p", file: since, since: "v1" });
  const old = folder();
  git(old, "clone", "-q", "--branch", "topic", "--single-branch", dir, ".");
  expect(git(`${out}`, "bundle", "list-heads", "since.bundle")).toContain("refs/heads/main");
  git(old, "fetch", "-q", `${out}/since.bundle`, "main:main");
  expect(tip(old, "main")).toBe(tip(dir, "main"));
});

test("a file in its place is replaced only when asked; nothing to export is said", async () => {
  const dir = seeded();
  const { alice, ok, run, out, bundle } = await started(dir);
  writeFileSync(bundle, "mine");
  const refused = await run(alice, ExportBundle, { project: "p", file: FILE });
  expect(refused.code).toBe("file-exists");
  expect(readFileSync(bundle, "utf8")).toBe("mine");
  const args = { project: "p", file: FILE, overwrite: true };
  expect((await run(alice, ExportBundle, { ...args, branch: "main", since: "main" })).code).toBe(
    "nothing-to-export",
  );
  expect((await run(alice, ExportBundle, { ...args, since: "nowhere" })).code).toBe("refused");
  expect(readFileSync(bundle, "utf8")).toBe("mine");
  // (the storage takes back what it was writing on its own time)
  await expect.poll(() => readdirSync(out)).toEqual(["p.bundle"]);
  await ok(alice, ExportBundle, args);
  git(dir, "bundle", "verify", "-q", bundle);
});

test("a bundle the CLI made fills an empty project, on its branch, even when it lies in it", async () => {
  const from = seeded();
  const dir = folder();
  git(from, "bundle", "create", "-q", `${dir}/p.bundle`, "--all");
  const { imports } = await started(dir);
  const { created } = await imports("resource://p/p.bundle");
  expect([...created].sort()).toEqual(["main", "topic", "v1"]);
  expect(tip(dir)).toBe(tip(from));
  expect(git(dir, "branch", "--show-current").trim()).toBe("main");
  expect(readFileSync(`${dir}/a.txt`, "utf8")).toBe("two\n");
  expect(git(dir, "status", "--porcelain")).toBe("?? p.bundle\n");
  git(dir, "fsck", "--strict");
});

test("a bundle with new commits moves the branches forward, and the files of the current one", async () => {
  const from = seeded();
  const dir = folder();
  git(dir, "clone", "-q", from, ".");
  git(dir, "branch", "-q", "topic", "origin/topic");
  const base = tip(from);
  commit(from, "a.txt", "three\n", "third");
  git(from, "branch", "-f", "topic", "main");
  const { bundle, imports } = await started(dir);
  git(from, "bundle", "create", "-q", bundle, `${base}..main`, "topic");
  expect(await imports()).toEqual({ ...none, updated: ["main", "topic"] });
  expect(tip(dir)).toBe(tip(from));
  expect(tip(dir, "topic")).toBe(tip(from));
  expect(readFileSync(`${dir}/a.txt`, "utf8")).toBe("three\n");
  expect(git(dir, "status", "--porcelain")).toBe("");
  // again: nothing is new
  expect(await imports()).toEqual(none);
});

test("commits and tags of the project's own stay: the bundle's come beside them", async () => {
  const from = seeded();
  const dir = folder();
  git(dir, "clone", "-q", from, ".");
  commit(dir, "mine.txt", "mine\n", "mine");
  git(dir, "tag", "v2");
  git(dir, "branch", "x");
  commit(from, "theirs.txt", "theirs\n", "theirs");
  git(from, "tag", "v2");
  git(from, "branch", "x/y");
  const mine = tip(dir);
  const { bundle, imports } = await started(dir);
  git(from, "bundle", "create", "-q", bundle, "--branches", "--tags");
  expect(await imports()).toEqual({
    created: ["topic"],
    updated: [],
    diverged: ["bundle/main"],
    kept: ["x/y", "v2"],
  });
  expect(tip(dir)).toBe(mine);
  expect(tip(dir, "v2")).toBe(mine);
  expect(tip(dir, "refs/remotes/bundle/main")).toBe(tip(from));
});

test("changes that are in the way keep every branch where it is", async () => {
  const from = seeded();
  const dir = folder();
  git(dir, "clone", "-q", from, ".");
  git(dir, "branch", "-q", "topic", "origin/topic");
  const [main, topic] = [tip(dir), tip(dir, "topic")];
  commit(from, "a.txt", "three\n", "third");
  git(from, "branch", "-f", "topic", "main");
  put(dir, "a.txt", "not committed\n");
  const { alice, run, bundle } = await started(dir);
  git(from, "bundle", "create", "-q", bundle, "--branches");
  const refused = await run(alice, ImportBundle, { project: "p", file: FILE });
  expect(refused.code).toBe("refused");
  expect([tip(dir), tip(dir, "topic")]).toEqual([main, topic]);
  expect(readFileSync(`${dir}/a.txt`, "utf8")).toBe("not committed\n");
});

test("what cannot be imported is refused, and leaves nothing", async () => {
  const from = seeded();
  const dir = folder();
  const { alice, run, bundle } = await started(dir);
  const code = async () => (await run(alice, ImportBundle, { project: "p", file: FILE })).code;
  expect(await code()).toBe("no-bundle");
  writeFileSync(bundle, "no bundle at all");
  expect(await code()).toBe("not-a-bundle");
  // it continues commits the project has not
  git(from, "bundle", "create", "-q", bundle, "v1..main");
  const lacking = await run(alice, ImportBundle, { project: "p", file: FILE });
  expect(lacking.code).toBe("missing-base");
  expect(lacking.error).toContain(tip(from, "v1^{commit}"));
  // cut short on its way
  rmSync(bundle);
  git(from, "bundle", "create", "-q", bundle, "--all");
  writeFileSync(bundle, readFileSync(bundle).subarray(0, -40));
  expect(await code()).toBe("refused");
  // a ref whose commit is in no pack
  rmSync(bundle);
  git(from, "bundle", "create", "-q", bundle, "topic");
  const lies = readFileSync(bundle, "latin1").replace(
    /^[0-9a-f]{40} refs\/heads\/topic/m,
    `${"1".repeat(40)} refs/heads/topic`,
  );
  writeFileSync(bundle, lies, "latin1");
  expect(await code()).toBe("refused");
  expect(existsSync(`${dir}/.git`)).toBe(false);
  // and a folder with files is no place for one
  git(from, "bundle", "create", "-q", bundle, "--all");
  put(dir, "own.txt", "own\n");
  expect(await code()).toBe("holds-files");
  expect(readdirSync(dir)).toEqual(["own.txt"]);
});

test("a .git that cannot be opened is left as it is", async () => {
  const from = seeded();
  // a repository that lost its HEAD, with files and without, and the file that links a worktree
  const damaged = seeded();
  rmSync(`${damaged}/.git/HEAD`);
  const bare = seeded();
  for (const name of [".git/HEAD", "a.txt", "docs"]) rmSync(`${bare}/${name}`, { recursive: true });
  const worktree = `${folder()}/tree`;
  git(seeded(), "worktree", "add", "-q", worktree, "topic");
  for (const dir of [damaged, bare, worktree]) {
    const { alice, run, bundle } = await started(dir);
    git(from, "bundle", "create", "-q", bundle, "--all");
    const before = readdirSync(dir, { recursive: true }).sort();
    const refused = await run(alice, ImportBundle, { project: "p", file: FILE });
    expect(refused.code).toBe("refused");
    expect(refused.error).toContain(".git is there");
    expect(readdirSync(dir, { recursive: true }).sort()).toEqual(before);
  }
});

test("a bundle is not replaced by a file of its own history", async () => {
  // the bundle's path, and what its history has: the same, its folder as a file, a folder there
  for (const [at, path] of [
    ["p.bundle", "p.bundle"],
    ["in/p.bundle", "in"],
    ["p.bundle", "p.bundle/x"],
  ] as const) {
    const from = seeded();
    commit(from, path, "in its way", "a file in the bundle's way");
    const dir = folder();
    put(dir, at, "");
    rmSync(`${dir}/${at}`);
    git(from, "bundle", "create", "-q", `${dir}/${at}`, "--all");
    const bytes = readFileSync(`${dir}/${at}`);
    const { alice, run } = await started(dir);
    const refused = await run(alice, ImportBundle, { project: "p", file: `resource://p/${at}` });
    expect(refused.code).toBe("refused");
    expect(refused.error).toContain(`${at}: move the bundle`);
    expect(readFileSync(`${dir}/${at}`).equals(bytes)).toBe(true);
    expect(readdirSync(dir)).toEqual([at.split("/")[0]]);
  }
});

test("a first checkout that fails leaves none of its files", async () => {
  const from = seeded();
  // a name no folder takes, which only the index and a tree can hold
  const blob = git(from, "rev-parse", "HEAD:a.txt").trim();
  git(from, "update-index", "--add", "--cacheinfo", `100644,${blob},${"n".repeat(300)}`);
  git(from, "commit", "-q", "-m", "a long name");
  const fresh = folder();
  const unborn = folder();
  git(unborn, "init", "-q", "-b", "main");
  put(unborn, "mine.txt", "staged\n");
  git(unborn, "add", "mine.txt");
  rmSync(`${unborn}/mine.txt`);
  for (const dir of [fresh, unborn]) {
    const had = readdirSync(dir);
    const { alice, run, bundle } = await started(dir);
    git(from, "bundle", "create", "-q", bundle, "--all");
    for (let i = 0; i < 2; i++) {
      const refused = await run(alice, ImportBundle, { project: "p", file: FILE });
      expect(refused.code).toBe("refused");
      expect(readdirSync(dir)).toEqual(had);
    }
  }
  expect(git(unborn, "for-each-ref")).toBe("");
  expect(git(unborn, "status", "--porcelain")).toBe("AD mine.txt\n");
});

test("a branch that went apart is left out where an earlier import's is in its way", async () => {
  const from = seeded();
  const dir = folder();
  git(dir, "clone", "-q", from, ".");
  commit(from, "theirs.txt", "theirs\n", "theirs");
  git(dir, "update-ref", "refs/remotes/bundle/x", "HEAD");
  git(dir, "branch", "x/y", `${git(dir, "commit-tree", "-m", "mine", "HEAD^{tree}").trim()}`);
  git(from, "branch", "x/y");
  const { bundle, imports } = await started(dir);
  git(from, "bundle", "create", "-q", bundle, "main", "x/y");
  expect(await imports()).toEqual({ ...none, updated: ["main"], kept: ["x/y"] });
  expect(tip(dir)).toBe(tip(from));
});

test("a name that leaves the refs is not written", async () => {
  const from = seeded();
  const dir = folder();
  const { bundle, imports } = await started(dir);
  git(from, "bundle", "create", "-q", bundle, "--branches");
  const crafted = readFileSync(bundle, "latin1").replace(
    "refs/heads/topic",
    "refs/heads/../../evil",
  );
  writeFileSync(bundle, crafted, "latin1");
  expect((await imports()).created).toEqual(["main"]);
  expect(existsSync(`${dir}/evil`) || existsSync(`${dir}/.git/evil`)).toBe(false);
});

test("a bundle is for who sees the whole project, and its file for who may write there", async () => {
  const { h, alice, bob, agent, run } = await started(seeded());
  await h.api("runtime", RT, "setRules", [
    { path: "resource://p/docs", mode: "hidden", user: "bob" },
    { path: "resource://out", mode: "read", user: "bob" },
  ]);
  const export_ = (who: string, file: string) => run(who, ExportBundle, { project: "p", file });
  expect((await export_(agent, FILE)).status).toBe(404);
  expect((await export_(bob, FILE)).status).toBe(403);
  expect((await export_(bob, "resource://p/x.bundle")).status).toBe(403);
  expect((await export_(alice, FILE)).status).toBe(200);
});

test("on a page: asked where to, told what came, and a branch that went apart is merged", async () => {
  const from = seeded();
  const dir = folder();
  git(dir, "clone", "-q", from, ".");
  commit(dir, "mine.txt", "mine\n", "mine");
  const t = await started(dir);
  const { actions } = await t.ok<{ actions: { title: string; command: string }[] }>(
    t.alice,
    FileActionsFor,
    { uris: ["resource://p"] },
  );
  const offered = actions.map((a) => a.command);
  expect(offered).toContain(ExportBundle.id);
  expect(offered).toContain(ImportBundle.id);

  const tab = new Subscriber("desk", await t.h.connectWith(t.alice, RT));
  const { surfaceId } = await t.ok<{ surfaceId: string }>(t.alice, ShowHistory, { project: "p" });
  // biome-ignore lint/suspicious/noExplicitAny: a view's model is any JSON
  const model = (id: string) => tab.model(id) as any;
  await tab.until(() => !!model(surfaceId)?.status);
  const dialog = () => model(dialogsView("alice"))?.dialog;
  const answers = async (title: string, choice: string, values = {}) => {
    await tab.until(() => dialog()?.title === title);
    const { id } = dialog();
    await tab.act(dialogsView("alice"), "answer", { id, choice, values });
    await tab.until(() => dialog()?.id !== id);
  };
  const exported = tab.act(surfaceId, "exportBundle", {});
  await answers("Export /p as a git bundle", "ok", { file: "/out/mine.bundle", since: "v1" });
  await exported;
  expect(model(surfaceId).error).toBeFalsy();
  expect(readdirSync(t.out)).toEqual(["mine.bundle"]);

  commit(from, "theirs.txt", "theirs\n", "theirs");
  git(from, "bundle", "create", "-q", t.bundle, "--all");
  const imported = tab.act(surfaceId, "importBundle", {});
  await answers("Import from a git bundle", "ok", { file: "/out/p.bundle", project: "/p" });
  await answers("Merge bundle/main into main?", "ok");
  await imported;
  expect(model(surfaceId).error).toBeFalsy();
  expect(readdirSync(dir).sort()).toEqual([".git", "a.txt", "docs", "mine.txt", "theirs.txt"]);
  expect(git(dir, "status", "--porcelain")).toBe("");
});
