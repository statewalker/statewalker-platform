// Push and pull over HTTPeers (statewalker/statewalker-root#858): a remote
// `httpeers://<peer>/<repo>` reached through the workspace's `GitMesh`, which a stand-in fragment
// provides here as the part of the platform that joins the runtime to a mesh would: peer B serves
// a repository with webrun-vcs' `meshGitHandler`, its hub's membership tokens checked.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { defineFragment, provide } from "@statewalker/core.kernel";
import { generateSigner, mintToken } from "@statewalker/httpeers-access/issuer";
import { createMemoryHistoryWithOperations } from "@statewalker/vcs-core";
import { createRepositoryFacade, createTransportRefStore } from "@statewalker/vcs-transport";
import { gitRules, meshGitHandler, servePeerConnection } from "@statewalker/vcs-transport-httpeers";
import { fetchOverDuplex } from "@statewalker/webrun-http-streams";
import { expect, test } from "vitest";
import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { AddRemote, Commit, GitMesh, Init, Pull, Push, ShowHistory } from "../src/api.js";
import { RT, start } from "./app.js";
import { folder, git, put } from "./cli.js";

/** Peer B: an in-memory repository served to the mesh; peer A (the runtime) calls it with a
 * membership token of `roles`. */
async function peerB(roles: string[]) {
  const signer = await generateSigner();
  const history = createMemoryHistoryWithOperations();
  await history.initialize();
  const refStore = createTransportRefStore(history.refs);
  const handler = meshGitHandler({
    repository: createRepositoryFacade({ history }),
    refStore,
    access: { issuer: signer.mesh, rules: gitRules({ contributors: true }) },
  });
  const token = await mintToken({ signer, sub: "peer-a", roles, ttlMs: 60_000 });
  const edge = servePeerConnection(handler, { remotePeer: "peer-a" });
  const urls: string[] = [];
  const mesh = defineFragment({
    id: "org.example.mesh",
    version: "1.0.0",
    contributes: () => [
      provide(GitMesh, {
        level: "workspace",
        create: () => ({
          peerUrl: (peer: string) => `http://local/mesh/${peer}`,
          token: async () => token,
          fetch: async (request: Request) => {
            urls.push(new URL(request.url).pathname);
            return fetchOverDuplex(edge, new Request(request, { duplex: "half" } as RequestInit));
          },
        }),
      }),
    ],
  });
  /** A commit of `files` (flat) on `parent`, made peer B's main. */
  const commitOnTop = async (parent: string, files: Record<string, string>) => {
    const ident = {
      name: "Peer B",
      email: "b@example.com",
      timestamp: 1_700_000_000,
      tzOffset: "+0000",
    };
    const entries = [];
    for (const [name, text] of Object.entries(files))
      entries.push({
        name,
        mode: 0o100644,
        id: await history.blobs.store([new TextEncoder().encode(text)]),
      });
    const tree = await history.trees.store(entries.sort((x, y) => x.name.localeCompare(y.name)));
    const id = await history.commits.store({
      tree,
      parents: [parent],
      author: ident,
      committer: ident,
      message: "from b\n",
    });
    await refStore.update("refs/heads/main", id);
    return id;
  };
  return { mesh, refStore, urls, commitOnTop };
}

/** A repository made by the CLI with one commit, as project `p`. */
function project() {
  const dir = folder();
  git(dir, "init", "-q", "-b", "main");
  put(dir, "a.txt", "one\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "first");
  return dir;
}

const onDisk = (dir: string) => ({ name: "p", files: { backend: "node", root: dir } });
const REMOTE = "httpeers://peer-b/repo.git";

test("push to a peer, then pull what the peer has: smart HTTP over the mesh", async () => {
  const b = await peerB(["admin"]);
  const dir = project();
  const { alice, ok } = await start([onDisk(dir)], [b.mesh]);
  await ok(alice, AddRemote, { project: "p", name: "peer", url: REMOTE });
  put(dir, "b.txt", "b\n");
  const { id } = await ok<{ id: string }>(alice, Commit, { project: "p", message: "second" });
  await ok(alice, Push, { project: "p", remote: "peer" });
  expect(await b.refStore.get("refs/heads/main")).toBe(id);
  expect(b.urls[0]).toBe("/mesh/peer-b/repo.git/info/refs");
  // and back: peer B commits on top (c.txt), the pull fast-forwards the project to it
  const on = await b.commitOnTop(id, { "a.txt": "one\n", "b.txt": "b\n", "c.txt": "from b\n" });
  const pulled = await ok<{ head: string }>(alice, Pull, { project: "p", remote: "peer" });
  expect(pulled.head).toBe(on);
  expect(git(dir, "rev-parse", "HEAD").trim()).toBe(on);
  expect(readFileSync(join(dir, "c.txt"), "utf8")).toBe("from b\n");
  expect(git(dir, "status", "--porcelain")).toBe("");
  git(dir, "fsck", "--strict");
});

test("a member's token may not push to the peer's main", async () => {
  const b = await peerB(["member"]);
  const dir = project();
  const { alice, ok, run } = await start([onDisk(dir)], [b.mesh]);
  await ok(alice, AddRemote, { project: "p", name: "peer", url: REMOTE });
  expect((await run(alice, Push, { project: "p", remote: "peer" })).status).not.toBe(200);
  expect(await b.refStore.get("refs/heads/main")).toBeUndefined();
});

test("without a mesh, an httpeers remote is not reached", async () => {
  const dir = project();
  const { alice, ok, run } = await start([onDisk(dir)]);
  await ok(alice, AddRemote, { project: "p", name: "peer", url: REMOTE });
  const r = await run(alice, Push, { project: "p", remote: "peer" });
  expect(r.status).not.toBe(200);
});

test("a pull whose branches diverged merges them (fetch and merge, git's --no-rebase)", async () => {
  const b = await peerB(["admin"]);
  const dir = project();
  const { alice, ok } = await start([onDisk(dir)], [b.mesh]);
  await ok(alice, AddRemote, { project: "p", name: "peer", url: REMOTE });
  await ok(alice, Push, { project: "p", remote: "peer" });
  const base = git(dir, "rev-parse", "HEAD").trim();
  // both sides move on from the same commit: peer B adds c.txt, the project b.txt
  await b.commitOnTop(base, { "a.txt": "one\n", "c.txt": "from b\n" });
  put(dir, "b.txt", "b\n");
  await ok(alice, Commit, { project: "p", message: "mine" });
  await ok(alice, Pull, { project: "p", remote: "peer" });
  expect(readFileSync(join(dir, "b.txt"), "utf8")).toBe("b\n");
  expect(readFileSync(join(dir, "c.txt"), "utf8")).toBe("from b\n");
  expect(git(dir, "rev-list", "--parents", "-n", "1", "HEAD").trim().split(" ")).toHaveLength(3);
  git(dir, "fsck", "--strict");
});

test("a first pull into a new repository is on the change stream: its files are news", async () => {
  const b = await peerB(["admin"]);
  const dir = project();
  const empty = folder();
  const { h, alice, ok } = await start(
    [onDisk(dir), { name: "q", files: { backend: "node", root: empty } }],
    [b.mesh],
  );
  await ok(alice, AddRemote, { project: "p", name: "peer", url: REMOTE });
  await ok(alice, Push, { project: "p", remote: "peer" });
  await ok(alice, Init, { project: "q" });
  await ok(alice, AddRemote, { project: "q", name: "peer", url: REMOTE });
  const tab = new Subscriber("alice", await h.connectWith(alice, RT));
  const { surfaceId } = await ok<{ surfaceId: string }>(alice, ShowHistory, { project: "q" });
  await tab.until(() => (tab.model(surfaceId) as { labels?: unknown })?.labels);
  expect((tab.model(surfaceId) as { stale?: number }).stale).toBeFalsy();
  await ok(alice, Pull, { project: "q", remote: "peer" });
  expect(readFileSync(join(empty, "a.txt"), "utf8")).toBe("one\n");
  await tab.until(() => Number((tab.model(surfaceId) as { stale?: number })?.stale) > 0);
});
