// The git fragment's history commands on its test application (statewalker/statewalker-root#858):
// a repository made by the git CLI read and written through the runtime's commands, and back
// (the CLI agrees, `git fsck --strict` holds); a repository made by the fragment in a project the
// runtime stores; access: `.git` is the caller's to reach, a change needs the whole project.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { withinFiles } from "@statewalker/core.sdk/access/tokens";
import { describe, expect, test } from "vitest";
import {
  type Branches,
  Commit,
  type CommitInfo,
  CreateBranch,
  Diff,
  Discard,
  GetStatus,
  Init,
  ListBranches,
  ListCommitFiles,
  ListRemotes,
  Log,
  Push,
  Restore,
  Stage,
  type Status,
  Switch,
} from "../src/api.js";
import { start } from "./app.js";
import { folder, git, put } from "./cli.js";

/** A repository made by the CLI: two commits on main, then a change and a new file. */
function cliRepository() {
  const dir = folder();
  git(dir, "init", "-q", "-b", "main");
  put(dir, "a.txt", "one\n");
  put(dir, "docs/readme.md", "# Readme\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "first");
  put(dir, "a.txt", "one\ntwo\n");
  git(dir, "commit", "-q", "-am", "second");
  put(dir, "a.txt", "one\ntwo\nthree\n");
  put(dir, "new.txt", "new\n");
  return dir;
}

const onDisk = (dir: string) => ({ name: "p", files: { backend: "node", root: dir } });

describe("a repository made by the git CLI round-trips", () => {
  test("status, diff and log read what the CLI wrote", async () => {
    const dir = cliRepository();
    const { alice, ok } = await start([onDisk(dir)]);
    const status = await ok<Status>(alice, GetStatus, { project: "p" });
    expect(status.branch).toBe("main");
    expect(status.head).toBe(git(dir, "rev-parse", "HEAD").trim());
    expect(status.entries).toEqual([
      { path: "a.txt", state: "modified", unstaged: "M" },
      { path: "new.txt", state: "untracked", unstaged: "?" },
    ]);
    const { text } = await ok<{ text: string }>(alice, Diff, { project: "p" });
    expect(text).toContain("+three");
    expect(text).not.toContain("new.txt");
    const { commits } = await ok<{ commits: CommitInfo[] }>(alice, Log, { project: "p" });
    expect(commits.map((c) => c.message.trim())).toEqual(["second", "first"]);
    expect(commits.map((c) => c.id)).toEqual(git(dir, "log", "--format=%H").trim().split("\n"));
    expect(commits[0]).toMatchObject({ author: "Cli", email: "cli@example.com" });
  });

  test("a commit through the runtime is the CLI's history; fsck holds", async () => {
    const dir = cliRepository();
    const { alice, ok } = await start([onDisk(dir)]);
    const { id } = await ok<{ id: string }>(alice, Commit, { project: "p", message: "third" });
    expect(git(dir, "rev-parse", "HEAD").trim()).toBe(id);
    expect(git(dir, "log", "--format=%s %an").trim().split("\n")).toEqual([
      "third alice",
      "second Cli",
      "first Cli",
    ]);
    expect(git(dir, "status", "--porcelain")).toBe("");
    expect(git(dir, "show", "HEAD:new.txt")).toBe("new\n");
    git(dir, "fsck", "--strict");
    // and back: the CLI commits on top, the runtime reads it
    put(dir, "b.txt", "b\n");
    git(dir, "add", "b.txt");
    git(dir, "commit", "-q", "-m", "fourth");
    const { commits } = await ok<{ commits: CommitInfo[] }>(alice, Log, { project: "p", max: 2 });
    expect(commits.map((c) => c.message.trim())).toEqual(["fourth", "third"]);
    expect((await ok<Status>(alice, GetStatus, { project: "p" })).clean).toBe(true);
  });

  test("commit of chosen paths leaves the rest", async () => {
    const dir = cliRepository();
    const { alice, ok } = await start([onDisk(dir)]);
    await ok(alice, Commit, { project: "p", message: "only a", paths: ["a.txt"] });
    expect(git(dir, "status", "--porcelain")).toBe("?? new.txt\n");
  });

  test("branches: made and switched through the runtime, seen by the CLI", async () => {
    const dir = cliRepository();
    const { alice, ok } = await start([onDisk(dir)]);
    await ok(alice, Commit, { project: "p", message: "third" });
    await ok(alice, CreateBranch, { project: "p", name: "feature" });
    git(dir, "branch", "cli-made");
    expect(await ok<Branches>(alice, ListBranches, { project: "p" })).toMatchObject({
      current: "main",
      branches: ["cli-made", "feature", "main"],
    });
    await ok(alice, Switch, { project: "p", name: "topic", create: true });
    expect(git(dir, "branch", "--show-current").trim()).toBe("topic");
    put(dir, "topic.txt", "t\n");
    await ok(alice, Commit, { project: "p", message: "on topic" });
    await ok(alice, Switch, { project: "p", name: "main" });
    expect(git(dir, "branch", "--show-current").trim()).toBe("main");
    expect(() => readFileSync(join(dir, "topic.txt"))).toThrow();
    expect(git(dir, "status", "--porcelain")).toBe("");
  });

  test("restore puts a file back from the index, or from a commit", async () => {
    const dir = cliRepository();
    const { alice, ok, run } = await start([onDisk(dir)]);
    // what was changed since would be lost: asked about, and there is no page to ask on
    const asked = await run(alice, Restore, { project: "p", paths: ["a.txt"] });
    expect(asked.status).toBe(422);
    await ok(alice, Restore, { project: "p", paths: ["a.txt"], confirm: false });
    expect(readFileSync(join(dir, "a.txt"), "utf8")).toBe("one\ntwo\n");
    await ok(alice, Restore, { project: "p", paths: ["a.txt"], source: "HEAD~1", confirm: false });
    expect(readFileSync(join(dir, "a.txt"), "utf8")).toBe("one\n");
    expect(git(dir, "diff", "--stat").trim()).toContain("a.txt");
  });
});

describe("a repository the fragment makes", () => {
  test("init in a project the runtime stores, then commit and log", async () => {
    const { alice, ok, call } = await start(["p"]);
    await call(alice, "writeContent", ["resource://p/hello.md", "# Hello\n"]).catch(() => {});
    expect(await ok(alice, Init, { project: "p" })).toEqual({ created: true });
    expect(await ok(alice, Init, { project: "p" })).toEqual({ created: false });
    const write = await ok<{ uri: string }>(
      alice,
      { id: "system.files/write" },
      {
        uri: "resource://p/hello.md",
        text: "# Hello\n",
      },
    );
    expect(write.uri).toBe("resource://p/hello.md");
    const before = await ok<Status>(alice, GetStatus, { project: "p" });
    expect(before.entries).toEqual([{ path: "hello.md", state: "untracked", unstaged: "?" }]);
    const { id } = await ok<{ id: string }>(alice, Commit, { project: "p", message: "hello" });
    const { commits } = await ok<{ commits: CommitInfo[] }>(alice, Log, { project: "p" });
    expect(commits.map((c) => c.id)).toEqual([id]);
    expect((await ok<Status>(alice, GetStatus, { project: "p" })).clean).toBe(true);
  });

  test("init leaves out what the builds write, unless the project has a .gitignore", async () => {
    const { alice, ok } = await start(["p", "q"]);
    const write = (uri: string, text: string) =>
      ok(alice, { id: "system.files/write" }, { uri: `resource://${uri}`, text });
    for (const p of ["p", "q"]) {
      await write(`${p}/.project/manifest.json`, `{"name":"${p}","output":"dist/www"}`);
      await write(`${p}/dist/www/index.html`, "<p>built</p>");
      await write(`${p}/index.html`, "<p>source</p>");
    }
    await write("q/.gitignore", "*.log\n");
    const untracked = async (project: string) =>
      (await ok<Status>(alice, GetStatus, { project })).entries.map((e) => e.path);
    await ok(alice, Init, { project: "p" });
    expect(await untracked("p")).not.toContain("dist/");
    expect(await untracked("p")).toEqual(expect.arrayContaining([".gitignore", "index.html"]));
    await ok(alice, Init, { project: "q" });
    expect(await untracked("q")).toContain("dist/");
  });

  test("a project that is no repository says so", async () => {
    const { alice, run } = await start(["p"]);
    const r = await run(alice, GetStatus, { project: "p" });
    expect(r.status).toBe(422);
    expect(r.code).toBe("not-a-repository");
    expect(r.data).toEqual({ project: "p" });
    expect(r.error).toBe("p is not a repository (git init)");
  });

  test("an unknown project, a bad argument and what git refuses are told apart (#1009)", async () => {
    const dir = cliRepository();
    const { alice, run } = await start([{ name: "p", files: { backend: "node", root: dir } }]);
    const unknown = await run(alice, Log, { project: "nope" });
    expect([unknown.status, unknown.code, unknown.data]).toEqual([
      422,
      "unknown-project",
      { project: "nope" },
    ]);
    expect(unknown.error).toBe('No project "nope"');
    // the input's schema: a commit's message is some text, and no other argument is taken
    const empty = await run(alice, Commit, { project: "p", message: "  " });
    expect([empty.status, empty.code]).toEqual([400, "invalid-input"]);
    const extra = await run(alice, Log, { project: "p", limit: 3 });
    expect([extra.status, extra.code]).toEqual([400, "invalid-input"]);
    // a branch that exists: git's refusal, its reason kept
    const again = await run(alice, CreateBranch, { project: "p", name: "main" });
    expect([again.status, again.code]).toEqual([422, "refused"]);
    expect(again.error).toMatch(/^Git refused it in p: /);
  });
});

describe("access", () => {
  test("an agent is told the history, and may do no more unless the owner grants it", async () => {
    const dir = cliRepository();
    const { h, agent, run } = await start([onDisk(dir)]);
    const p = { project: "p" };
    const reads: [{ id: string }, object][] = [
      [GetStatus, p],
      [Diff, p],
      [Log, p],
      [ListBranches, p],
      [ListCommitFiles, { ...p, id: git(dir, "rev-parse", "HEAD").trim() }],
    ];
    for (const [c, args] of reads) expect((await run(agent, c, args)).status, c.id).toBe(200);
    // a commit nobody allowed, what undoes, and the rest
    const head = git(dir, "rev-parse", "HEAD");
    const others: [{ id: string }, object][] = [
      [Commit, { ...p, message: "x" }],
      [Commit, { ...p, message: "x", amend: true }],
      [Stage, { ...p, paths: ["a.txt"] }],
      [Discard, { ...p, paths: ["a.txt"] }],
      [Restore, { ...p, paths: ["a.txt"] }],
      [Switch, { ...p, name: "other", create: true }],
      [CreateBranch, { ...p, name: "other" }],
      [ListRemotes, p],
      [Push, p],
    ];
    for (const [c, args] of others) expect((await run(agent, c, args)).status, c.id).toBe(404);
    expect(git(dir, "rev-parse", "HEAD")).toBe(head);
    // one held to chosen files is told nothing of the others
    const held = withinFiles(agent, ["p/**/*.txt"]);
    for (const [c, args] of reads) expect((await run(held, c, args)).status, c.id).toBe(404);
    // one that reaches all files but those of a closed folder elsewhere is told as any agent is
    const closed = withinFiles(agent, ["**", "!hr/pay"]);
    for (const [c, args] of reads) expect((await run(closed, c, args)).status, c.id).toBe(200);
    for (const [c, args] of others) expect((await run(closed, c, args)).status, c.id).toBe(404);
    // its files stay hidden from them
    const config = { uri: "resource://p/.git/config" };
    expect((await run(agent, { id: "system.files/read" }, config)).status).toBe(404);
    // a rule of the owner's closes the history too
    await h.api("runtime", "alice/git", "setRules", [
      { path: "resource://p/.git", mode: "hidden", agent: true },
    ]);
    for (const [c, args] of reads) expect((await run(agent, c, args)).status, c.id).toBe(404);
    await h.api("runtime", "alice/git", "setRules", [
      { path: "resource://p/.git", mode: "read", agent: true },
    ]);
    expect((await run(agent, GetStatus, { project: "p" })).status).toBe(200);
    // read only: no commit
    expect((await run(agent, Commit, { project: "p", message: "x" })).status).toBe(403);
  });

  test("a member reads only what they see, and changes nothing while the project hides some", async () => {
    const dir = cliRepository();
    put(dir, "secret/key.txt", "k\n");
    const { h, alice, bob, ok, run } = await start([onDisk(dir)]);
    await h.api("runtime", "alice/git", "setRules", [
      { path: "resource://p/secret", mode: "hidden", user: "bob" },
    ]);
    const mine = await ok<Status>(alice, GetStatus, { project: "p" });
    // git shows an untracked folder as one entry
    expect(mine.entries.map((e) => e.path)).toContain("secret/");
    const bobs = await ok<Status>(bob, GetStatus, { project: "p" });
    expect(bobs.entries.map((e) => e.path)).toEqual(["a.txt", "new.txt"]);
    expect((await run(bob, Commit, { project: "p", message: "x" })).status).toBe(403);
    expect(
      (await run(bob, Restore, { project: "p", paths: ["a.txt"], confirm: false })).status,
    ).toBe(403);
    // a diff says the same whatever the repository's configuration
    put(dir, "secret/key.txt", "HIDDEN\n");
    put(dir, "a.txt", "SHOWN\n");
    const settings = [
      ["diff.srcPrefix=a/pub/", "diff.dstPrefix=b/pub/"],
      ["diff.noprefix=true"],
      ["diff.mnemonicPrefix=true"],
      ["color.ui=always"],
      ["diff.submodule=log"],
    ];
    await ok(alice, Commit, { project: "p", message: "both", paths: ["secret"] });
    put(dir, "secret/key.txt", "HIDDEN too\n");
    for (const its of settings) {
      const each = its.map((one) => one.split("="));
      for (const [key = "", value = ""] of each) git(dir, "config", key, value);
      const { text } = await ok<{ text: string }>(bob, Diff, { project: "p" });
      expect(text, String(its)).toContain("+SHOWN");
      expect(text, String(its)).not.toMatch(/HIDDEN|secret/);
      for (const [key = ""] of each) git(dir, "config", "--unset", key);
    }
    git(dir, "checkout", "-q", "--", ".");
    // which commits changed a hidden file is not told either
    await ok(alice, Commit, { project: "p", message: "third" });
    const log = async (who: string) =>
      (await ok<{ commits: CommitInfo[] }>(who, Log, { project: "p", path: "secret/key.txt" }))
        .commits.length;
    expect([await log(alice), await log(bob)]).toEqual([1, 0]);
  });

  test("a viewer reads the history and changes nothing", async () => {
    const dir = cliRepository();
    const { h, ok, run } = await start([onDisk(dir)]);
    const carol = await h.login("carol");
    await h.api("runtime", "alice/git", "share", "carol", "viewer");
    expect((await ok<Status>(carol, GetStatus, { project: "p" })).branch).toBe("main");
    expect((await run(carol, Commit, { project: "p", message: "x" })).status).toBe(403);
  });
});
