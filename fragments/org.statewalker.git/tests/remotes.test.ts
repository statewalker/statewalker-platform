// Push and pull over smart HTTP (statewalker/statewalker-root#858): the fragment's test
// application against the git CLI's own `http-backend`; a remote's URL is only http(s) or
// HTTPeers, never the host's own files.

import { afterEach, expect, test } from "vitest";
import {
  AddRemote,
  Commit,
  type CommitInfo,
  ListRemotes,
  Log,
  Pull,
  Push,
  type Remote,
  RemoveRemote,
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
  const leak = { project: "p", remote: "x", token: "vault:org.statewalker.model-proxy/api-key" };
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
