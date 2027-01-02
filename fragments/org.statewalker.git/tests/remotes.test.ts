// Push and pull over smart HTTP (statewalker/statewalker-root#858): the fragment's test
// application against the git CLI's own `http-backend`; a remote's URL is only http(s) or
// HTTPeers, never the host's own files.

import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Subscriber } from "@statewalker/core.host/testing";
import { dialogsView } from "@statewalker/system.workbench/api";
import { afterEach, expect, test } from "vitest";
import {
  AddRemote,
  type Branches,
  Clone,
  Commit,
  type CommitInfo,
  CreateBranch,
  Fetch,
  GetStatus,
  ListBranches,
  ListRemotes,
  Log,
  Pull,
  Push,
  type Remote,
  RemoveRemote,
  ShowHistory,
  type Status,
  Switch,
  Sync,
} from "../src/api.js";
import { RT, start } from "./app.js";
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
  const { h, alice, ok } = await start([onDisk(dir)]);
  await ok(alice, AddRemote, { project: "p", name: "mirror", url: server.url("mirror.git") });
  expect(git(dir, "remote", "get-url", "mirror").trim()).toBe(server.url("mirror.git"));
  const { remotes } = await ok<{ remotes: Remote[] }>(alice, ListRemotes, { project: "p" });
  expect(remotes).toEqual([
    { name: "mirror", url: server.url("mirror.git") },
    { name: "origin", url: server.url("repo.git") },
  ]);
  // a tool's removal, and its forced push, ask a person first
  for (const [tool, args] of [
    ["remote-remove", { project: "p", name: "mirror" }],
    ["push", { project: "p", remote: "mirror", force: true }],
  ] as const)
    await expect(
      h.api("runtime", RT, "tool", `org_statewalker_git__${tool}`, args, alice),
    ).rejects.toThrow(/nothing was changed/);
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
  // what was deleted, and can come back, does not make the folder taken
  const old = "resource://p/old.md";
  await t.ok(t.alice, { id: "system.files/write" }, { uri: old, text: "old" });
  await t.ok(t.alice, { id: "system.files/delete" }, { uri: old, confirm: false });
  expect(await t.ok(t.alice, Clone, { ...clone, token: "s3cret" })).toEqual({ branch: "trunk" });
  expect(git(dir, "status", "--short", "--branch").trim()).toBe("## trunk...origin/trunk");
  expect(git(dir, "log", "--format=%s").trim()).toBe("first");
  expect((await t.run(t.alice, Clone, { ...clone, token: "s3cret" })).code).toBe("not-empty");
  expect((await t.run(t.alice, Clone, { project: "p", url: bare })).status).toBe(403);
  expect(git(dir, "log", "--format=%s").trim()).toBe("first");
});

test("a clone that fails leaves what others put in the folder meanwhile", async () => {
  const dir = folder();
  const server = createServer((_, res) => {
    put(dir, "notes.md", "written meanwhile\n");
    res.writeHead(500).end();
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  closing.push(() => new Promise((done) => server.close(() => done())));
  const { port } = server.address() as AddressInfo;
  const t = await start([onDisk(dir)]);
  const failed = await t.run(t.alice, Clone, {
    project: "p",
    url: `http://127.0.0.1:${port}/x.git`,
  });
  expect(failed.code).toBe("refused");
  expect(readdirSync(dir)).toEqual(["notes.md"]);
});

test("a branch that follows one of another name is synchronized with it", async () => {
  const { dir, bare } = await served();
  git(dir, "switch", "-q", "-c", "topic", "--track", "origin/main");
  put(dir, "b.txt", "b\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "mine");
  const t = await start([onDisk(dir)]);
  expect(await t.ok(t.alice, Sync, { project: "p" })).toEqual({ pulled: false, pushed: true });
  expect(git(bare, "rev-parse", "main")).toBe(git(dir, "rev-parse", "topic"));
  expect(git(bare, "branch", "--list", "topic")).toBe("");
  expect(await apart(t)).toEqual({ name: "origin/main", ahead: 0, behind: 0, gone: false });
  // a push to another remote (a backup) moves nothing the branch follows
  git(bare, "clone", "-q", "--bare", bare, `${bare}/../backup.git`);
  git(`${bare}/../backup.git`, "config", "http.receivepack", "true");
  const { remotes } = await t.ok<{ remotes: Remote[] }>(t.alice, ListRemotes, { project: "p" });
  const url = String(remotes[0]?.url).replace("repo.git", "backup.git");
  await t.ok(t.alice, AddRemote, { project: "p", name: "backup", url });
  await t.ok(t.alice, Sync, { project: "p", remote: "backup" });
  expect(git(`${bare}/../backup.git`, "branch", "--list", "topic").trim()).toBe("topic");
  expect((await apart(t))?.name).toBe("origin/main");
});

test("a branch pushed by name goes to its own name, whatever it follows", async () => {
  const { dir, bare } = await served();
  const main = git(bare, "rev-parse", "main");
  const t = await start([onDisk(dir)]);
  await t.ok(t.alice, CreateBranch, { project: "p", name: "feat", from: "origin/main" });
  git(dir, "branch", "-q", "--set-upstream-to=origin/main", "feat");
  await t.ok(t.alice, Switch, { project: "p", name: "feat" });
  put(dir, "b.txt", "b\n");
  await t.ok(t.alice, Commit, { project: "p", message: "wip" });
  await t.ok(t.alice, Push, { project: "p", branch: "feat" });
  expect(git(bare, "rev-parse", "main")).toBe(main);
  expect(git(bare, "rev-parse", "feat")).toBe(git(dir, "rev-parse", "feat"));
});

test("a branch whose followed one is gone is published again, and follows it", async () => {
  const { dir, bare } = await served();
  git(bare, "branch", "feature", "main");
  git(dir, "fetch", "-q", bare, "+refs/heads/*:refs/remotes/origin/*");
  git(dir, "switch", "-q", "-c", "topic", "--track", "origin/feature");
  git(bare, "branch", "-D", "feature");
  const t = await start([onDisk(dir)]);
  await t.ok(t.alice, Fetch, { project: "p" });
  expect((await apart(t))?.gone).toBe(true);
  expect(await t.ok(t.alice, Sync, { project: "p" })).toMatchObject({ pushed: true });
  expect(await apart(t)).toEqual({ name: "origin/topic", ahead: 0, behind: 0, gone: false });
  expect(await t.ok(t.alice, Sync, { project: "p" })).toMatchObject({ pushed: false });
});

/** A server that notes the authorization of every request, and refuses them. */
async function spying() {
  const heard: (string | undefined)[] = [];
  const spy = createServer((req, res) => {
    heard.push(req.headers.authorization);
    res.writeHead(401, { "www-authenticate": 'Basic realm="git"' }).end();
  });
  await new Promise<void>((done) => spy.listen(0, "127.0.0.1", done));
  closing.push(() => new Promise((done) => spy.close(() => done())));
  return { heard, url: `http://127.0.0.1:${(spy.address() as AddressInfo).port}/x.git` };
}

test("a token goes to no other server the repository's configuration names", async () => {
  const { dir } = await served({ token: "s3cret" });
  const { heard, url } = await spying();
  put(dir, "b.txt", "b\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "mine");
  // a partial clone fetches the objects it misses from its promisor remote
  const blob = git(dir, "rev-parse", "HEAD:b.txt").trim();
  rmSync(`${dir}/.git/objects/${blob.slice(0, 2)}/${blob.slice(2)}`, { force: true });
  git(dir, "config", "core.repositoryformatversion", "1");
  git(dir, "config", "extensions.partialClone", "evil");
  git(dir, "config", "remote.evil.url", url);
  git(dir, "config", "remote.evil.promisor", "true");
  git(dir, "config", "remote.evil.partialclonefilter", "blob:none");
  const t = await start([onDisk(dir)]);
  await t.run(t.alice, Push, { project: "p", token: "s3cret" });
  expect(heard.length).toBeGreaterThan(0);
  expect(heard.filter(Boolean)).toEqual([]);
});

test("a renamed private repository is found by its old address, with the token", async () => {
  const { dir, server, bare } = await served({ token: "s3cret" });
  const elsewhere = await spying();
  // as git hosts do: a request without the token learns nothing, not even that it was renamed
  const front = createServer(async (req, res) => {
    if (!req.headers.authorization) return void res.writeHead(401).end();
    const path = req.url ?? "";
    if (path.startsWith("/old.git"))
      return void res.writeHead(301, { location: path.replace("/old", "/repo") }).end();
    if (path.startsWith("/gone.git"))
      return void res.writeHead(301, { location: elsewhere.url + path.slice(9) }).end();
    const body: Buffer[] = [];
    for await (const part of req) body.push(part as Buffer);
    const headers = new Headers();
    for (const name of ["authorization", "content-type", "content-encoding", "git-protocol"])
      if (req.headers[name]) headers.set(name, String(req.headers[name]));
    const answer = await fetch(server.url(path.slice(1)), {
      method: req.method,
      headers,
      ...(req.method === "POST" ? { body: Buffer.concat(body) } : {}),
    });
    res.writeHead(answer.status, { "content-type": answer.headers.get("content-type") ?? "" });
    res.end(Buffer.from(await answer.arrayBuffer()));
  });
  await new Promise<void>((done) => front.listen(0, "127.0.0.1", done));
  closing.push(() => new Promise((done) => front.close(() => done())));
  const at = `http://127.0.0.1:${(front.address() as AddressInfo).port}`;
  git(dir, "remote", "set-url", "origin", `${at}/old.git`);
  const t = await start([onDisk(dir)]);
  const token = "s3cret";
  expect((await t.run(t.alice, Fetch, { project: "p" })).code).toBe("needs-token");
  await t.ok(t.alice, Fetch, { project: "p", token });
  put(dir, "b.txt", "b\n");
  await t.ok(t.alice, Commit, { project: "p", message: "mine" });
  await t.ok(t.alice, Push, { project: "p", token });
  expect(git(bare, "rev-parse", "main")).toBe(git(dir, "rev-parse", "main"));
  // and one that moved to another server does not take the token there
  git(dir, "remote", "set-url", "origin", `${at}/gone.git`);
  await t.run(t.alice, Push, { project: "p", token });
  expect(elsewhere.heard.length).toBeGreaterThan(0);
  expect(elsewhere.heard.filter(Boolean)).toEqual([]);
});

test("a remote without an address in the configuration is unknown", async () => {
  const { dir } = await served();
  const { heard, url } = await spying();
  git(dir, "config", "--remove-section", "remote.origin");
  mkdirSync(`${dir}/.git/remotes`, { recursive: true });
  writeFileSync(`${dir}/.git/remotes/origin`, `URL: ${url}\nPull: refs/heads/main:refs/heads/o\n`);
  const t = await start([onDisk(dir)]);
  const answer = await t.run(t.alice, Fetch, { project: "p", token: "s3cret" });
  expect(answer.code).toBe("unknown-remote");
  expect(heard).toEqual([]);
});

test("a token given on a page is asked, kept and sent for the very address contacted", async () => {
  const { dir, server } = await served({ token: "s3cret" });
  const { heard, url: elsewhere } = await spying();
  const t = await start([onDisk(dir)]);
  const tab = new Subscriber("desk", await t.h.connectWith(t.alice, RT));
  const { surfaceId } = await t.ok<{ surfaceId: string }>(t.alice, ShowHistory, { project: "p" });
  // biome-ignore lint/suspicious/noExplicitAny: a view's model is any JSON
  const model = (id: string) => tab.model(id) as any;
  await tab.until(() => !!model(surfaceId)?.status);
  const dialog = () => model(dialogsView("alice"))?.dialog;
  const answer = (choice: string, values = {}) =>
    tab.act(dialogsView("alice"), "answer", { id: dialog().id, choice, values });
  const fetched = tab.act(surfaceId, "fetch", {});
  await tab.until(() => !!dialog());
  expect(dialog().message).toContain(server.url("repo.git"));
  await answer("ok", { token: "s3cret" });
  await fetched;
  await tab.until(() => !dialog());
  // known now: not asked again
  await tab.act(surfaceId, "fetch", {});
  expect(dialog()).toBeFalsy();
  // somebody who writes the project's files sends pushes elsewhere: that address is asked for
  git(dir, "config", "remote.origin.pushurl", elsewhere);
  const pushed = tab.act(surfaceId, "push", {});
  await tab.until(() => !!dialog());
  expect(dialog().message).toContain(elsewhere);
  // and an address changed while the dialog is open gets nothing
  git(dir, "config", "remote.origin.pushurl", `${elsewhere}/other`);
  await answer("ok", { token: "s3cret" });
  await pushed;
  await tab.until(() => /address of origin changed/.test(model(surfaceId)?.error ?? ""));
  expect(heard.length).toBeGreaterThan(0);
  expect(heard.filter(Boolean)).toEqual([]);
});
