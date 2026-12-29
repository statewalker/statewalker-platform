// Push and pull over smart HTTP (statewalker/statewalker-root#858): the fragment's test
// application against the git CLI's own `http-backend`; a remote's URL is only http(s) or
// HTTPeers, never the host's own files.

import { readdirSync } from "node:fs";
import { afterEach, expect, test } from "vitest";
import {
  AddRemote,
  type Branches,
  Clone,
  Commit,
  type CommitInfo,
  Fetch,
  GetStatus,
  ListBranches,
  ListRemotes,
  Log,
  Pull,
  Push,
  type Remote,
  RemoveRemote,
  type Status,
  Switch,
  Sync,
} from "../src/api.js";
import { start } from "./app.js";
import { folder, git, put } from "./cli.js";
import { serveGit } from "./http-backend.js";

const closing: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closing.splice(0)) await close();
});

/** A bare repository `repo.git` served over smart HTTP, with one commit on main; the project `p`
 * a clone of it made by the CLI (its own `.git`), with `origin`. */
async function served(options: { token?: string } = {}) {
  const root = folder("git-served-");
  const seed = folder();
  git(seed, "init", "-q", "-b", "main");
  put(seed, "a.txt", "one\n");
  git(seed, "add", ".");
  git(seed, "commit", "-q", "-m", "first");
  git(root, "clone", "-q", "--bare", seed, "repo.git");
  git(`${root}/repo.git`, "config", "http.receivepack", "true");
  const server = await serveGit(root, options);
  closing.push(server.close);
  const dir = folder();
  git(dir, "clone", "-q", `${root}/repo.git`, ".");
  git(dir, "remote", "set-url", "origin", server.url("repo.git"));
  return { root, seed, dir, server, bare: `${root}/repo.git` };
}

const onDisk = (dir: string) => ({ name: "p", files: { backend: "node", root: dir } });

test("push sends a commit made through the runtime to the server", async () => {
  const { dir, bare } = await served();
  const { alice, ok } = await start([onDisk(dir)]);
  put(dir, "b.txt", "b\n");
  const { id } = await ok<{ id: string }>(alice, Commit, { project: "p", message: "second" });
  const { updates } = await ok<{ updates: { ref: string; status: string }[] }>(alice, Push, {
    project: "p",
  });
  expect(updates.map((u) => u.ref)).toEqual(["refs/heads/main"]);
  expect(git(bare, "rev-parse", "main").trim()).toBe(id);
  git(bare, "fsck", "--strict");
});

test("pull brings what another clone pushed, and the working tree follows", async () => {
  // the other clone reaches the bare repository by its path: the CLI runs synchronously, and the
  // server is in this process
  const { dir, bare } = await served();
  const other = folder();
  git(other, "clone", "-q", bare, ".");
  put(other, "c.txt", "from the other clone\n");
  git(other, "add", ".");
  git(other, "commit", "-q", "-m", "other");
  git(other, "push", "-q", "origin", "main");
  const { alice, ok } = await start([onDisk(dir)]);
  const pulled = await ok<{ head: string }>(alice, Pull, { project: "p" });
  expect(pulled.head).toBe(git(other, "rev-parse", "HEAD").trim());
  expect(git(dir, "show", "HEAD:c.txt")).toBe("from the other clone\n");
  expect(git(dir, "status", "--porcelain")).toBe("");
  const { commits } = await ok<{ commits: CommitInfo[] }>(alice, Log, { project: "p" });
  expect(commits.map((c) => c.message.trim())).toEqual(["other", "first"]);
});

test("a server that wants a token gets it; without it the push fails", async () => {
  const { dir, bare } = await served({ token: "s3cret" });
  const { alice, ok, run } = await start([onDisk(dir)]);
  put(dir, "b.txt", "b\n");
  const { id } = await ok<{ id: string }>(alice, Commit, { project: "p", message: "second" });
  expect((await run(alice, Push, { project: "p" })).status).not.toBe(200);
  await ok(alice, Push, { project: "p", token: "s3cret" });
  expect(git(bare, "rev-parse", "main").trim()).toBe(id);
});

test("remotes: added, listed and removed through the runtime, seen by the CLI", async () => {
  const { dir, server } = await served();
  const { alice, ok } = await start([onDisk(dir)]);
  await ok(alice, AddRemote, { project: "p", name: "mirror", url: server.url("mirror.git") });
  expect(git(dir, "remote", "get-url", "mirror").trim()).toBe(server.url("mirror.git"));
  const { remotes } = await ok<{ remotes: Remote[] }>(alice, ListRemotes, { project: "p" });
  expect(remotes).toEqual([
    { name: "mirror", url: server.url("mirror.git") },
    { name: "origin", url: server.url("repo.git") },
  ]);
  await ok(alice, RemoveRemote, { project: "p", name: "mirror" });
  expect(git(dir, "remote").trim()).toBe("origin");
});

test("a remote on the host's own files is refused, however it was named", async () => {
  const { dir, bare } = await served();
  const { alice, run } = await start([onDisk(dir)]);
  for (const url of [bare, `file://${bare}`, "ssh://host/repo.git"])
    expect((await run(alice, AddRemote, { project: "p", name: "x", url })).status).toBe(403);
  // written into .git/config by other means: still refused before any transport
  git(dir, "remote", "add", "local", bare);
  expect((await run(alice, Push, { project: "p", remote: "local" })).status).toBe(403);
  expect((await run(alice, Pull, { project: "p", remote: "local" })).status).toBe(403);
});

test("a vault secret is the owner's to name as a token: an editor's or an agent's is refused (gate)", async () => {
  const { dir } = await served();
  const { h, alice, bob, agent, ok, run } = await start([onDisk(dir)]);
  await ok(alice, AddRemote, { project: "p", name: "x", url: "https://example.invalid/r.git" });
  const leak = { project: "p", remote: "x", token: "vault:SYSTEM_AGENTS_MODEL_KEY" };
  const byBob = await run(bob, Push, leak);
  expect(byBob.status).toBe(403);
  expect(byBob.error).toMatch(/owner names a vault secret/);
  expect((await run(bob, Pull, leak)).status).toBe(403);
  // the owner's own agent, even granted `.git`, names no vault secret
  await h.api("runtime", "alice/git", "setRules", [
    { path: "resource://p/.git", mode: "write", agent: true },
  ]);
  const byAgent = await run(agent, Push, leak);
  expect(byAgent.status).toBe(403);
  expect(byAgent.error).toMatch(/owner names a vault secret/);
});

const apart = async (t: Awaited<ReturnType<typeof start>>) =>
  (await t.ok<Status>(t.alice, GetStatus, { project: "p" })).upstream;

test("status counts the commits apart as last fetched; sync pulls, then pushes", async () => {
  const { dir, bare } = await served();
  const t = await start([onDisk(dir)]);
  expect(await apart(t)).toEqual({ name: "origin/main", ahead: 0, behind: 0, gone: false });
  const other = folder();
  git(other, "clone", "-q", bare, ".");
  put(other, "c.txt", "theirs\n");
  git(other, "add", ".");
  git(other, "commit", "-q", "-m", "other");
  git(other, "push", "-q", "origin", "main");
  put(dir, "b.txt", "b\n");
  await t.ok(t.alice, Commit, { project: "p", message: "mine" });
  expect(await apart(t)).toMatchObject({ ahead: 1, behind: 0 });
  await t.ok(t.alice, Fetch, { project: "p" });
  expect(await apart(t)).toMatchObject({ ahead: 1, behind: 1 });
  // what the remote has more, and the branches at their commits
  const { commits } = await t.ok<{ commits: CommitInfo[] }>(t.alice, Log, {
    project: "p",
    incoming: true,
  });
  expect(commits.map((c) => c.message.trim())).toEqual(["other"]);
  const { tips } = await t.ok<Branches>(t.alice, ListBranches, { project: "p" });
  expect(tips).toEqual([
    { name: "main", id: git(dir, "rev-parse", "main").trim() },
    { name: "origin/main", id: git(bare, "rev-parse", "main").trim() },
  ]);
  expect(await t.ok(t.alice, Sync, { project: "p" })).toEqual({ pulled: true, pushed: true });
  expect(await apart(t)).toMatchObject({ ahead: 0, behind: 0 });
  expect(git(bare, "rev-parse", "main")).toBe(git(dir, "rev-parse", "main"));
  expect(await t.ok(t.alice, Sync, { project: "p" })).toEqual({ pulled: false, pushed: false });
});

test("a new branch is published by sync, and follows the remote's from then on", async () => {
  const { dir, bare } = await served();
  const t = await start([onDisk(dir)]);
  await t.ok(t.alice, Switch, { project: "p", name: "topic", create: true });
  expect(await apart(t)).toBeUndefined();
  expect(await t.ok(t.alice, Sync, { project: "p" })).toEqual({ pulled: false, pushed: true });
  expect(await apart(t)).toEqual({ name: "origin/topic", ahead: 0, behind: 0, gone: false });
  expect(git(dir, "rev-parse", "--abbrev-ref", "topic@{upstream}").trim()).toBe("origin/topic");
  expect(git(bare, "branch", "--list", "topic").trim()).toBe("topic");
});

test("a pull that conflicts says so, and the conflicts wait in the files", async () => {
  const { dir, bare } = await served();
  const other = folder();
  git(other, "clone", "-q", bare, ".");
  put(other, "a.txt", "theirs\n");
  git(other, "commit", "-q", "-am", "other");
  git(other, "push", "-q", "origin", "main");
  put(dir, "a.txt", "mine\n");
  git(dir, "commit", "-q", "-am", "mine");
  const t = await start([onDisk(dir)]);
  const reply = await t.run(t.alice, Sync, { project: "p" });
  expect(reply.code).toBe("not-merged");
  const status = await t.ok<Status>(t.alice, GetStatus, { project: "p" });
  expect(status.entries).toMatchObject([{ path: "a.txt", state: "conflicting" }]);
  expect(status.merging).toBeTruthy();
});

test("a repository is cloned into an empty folder, on its branch, and only there", async () => {
  const { bare, server } = await served({ token: "s3cret" });
  git(bare, "branch", "-m", "main", "trunk");
  const dir = folder();
  const t = await start([onDisk(dir)]);
  const clone = { project: "p", url: server.url("repo.git") };
  const refused = await t.run(t.alice, Clone, clone);
  expect(refused.code).toBe("needs-token");
  // a clone that failed leaves nothing
  expect(readdirSync(dir)).toEqual([]);
  expect(await t.ok(t.alice, Clone, { ...clone, token: "s3cret" })).toEqual({ branch: "trunk" });
  expect(git(dir, "status", "--short", "--branch").trim()).toBe("## trunk...origin/trunk");
  expect(git(dir, "log", "--format=%s").trim()).toBe("first");
  expect((await t.run(t.alice, Clone, { ...clone, token: "s3cret" })).code).toBe("not-empty");
  expect((await t.run(t.alice, Clone, { project: "p", url: bare })).status).toBe(403);
  expect(git(dir, "log", "--format=%s").trim()).toBe("first");
});
