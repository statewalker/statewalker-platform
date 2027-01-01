// A runtime across HTTPeers (statewalker/statewalker-root#834, step 5; N3, the consolidated
// spec's §14). The platform's host is a peer and serves its edge to the mesh (system.peers' ./host,
// @statewalker/system.peers/mesh); another peer calls /peers/<host>/runtimes/<user>/<name>/… with
// its mesh membership (checked by HTTPeers) and a grant from the runtime's owner (checked by the
// runtime's authorizer, bound to the calling peer). The runtime is there for a peer only when it
// has system.peers and its list admits that peer. Only HTTP routes cross. Two peers in one process
// over MessageChannel links (httpeers-bridge/ports).

import { localHost } from "@statewalker/core.host.node";
import { attenuate } from "@statewalker/core.sdk/access/tokens";
import { generateSigner, mintToken } from "@statewalker/httpeers-access/issuer";
import { pairedLinks } from "@statewalker/httpeers-bridge/ports";
import { ListFiles, WriteFile } from "@statewalker/system.files/api";
import { Expose, ID as PEERS, Unexpose } from "@statewalker/system.peers/api";
import { peersFetch, servePlatform } from "@statewalker/system.peers/host";
import { SetSetting } from "@statewalker/system.workbench/api";
import { datalog } from "@statewalker/webrun-biscuit";
import { expect, test } from "vitest";
import { catalog } from "../catalog.ts";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;
const RT = "alice/files";
const HOST = "peer-host"; // the platform's peer
const BOB_MACHINE = "peer-bob"; // another machine

async function setup({ expose = true } = {}) {
  const h = localHost(catalog, { debug: true });
  const alice = await h.login("alice");
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: "org.statewalker.app.files",
  });
  await h.api("runtime", RT, "run", WriteFile.id, { uri: "resource://notes/a.md", text: "# A" });
  if (expose) {
    await h.api("runtime", RT, "install", PEERS);
    await h.api("runtime", RT, "run", Expose.id, { peer: BOB_MACHINE });
  }

  const hub = await generateSigner(); // the mesh: its id is the hub's peerId
  const [hostLink, bobLink] = pairedLinks(HOST, BOB_MACHINE);
  const stop = await servePlatform({ link: hostLink, issuer: hub.mesh, edge: h.fetch });
  const membership = await mintToken({
    signer: hub,
    sub: BOB_MACHINE,
    roles: ["member"],
    ttlMs: 60_000,
  });
  const peer = peersFetch({ link: bobLink, membership });
  const at = async (
    fetcher: (r: Request) => Promise<Response>,
    token: string | undefined,
    path: string,
    init: RequestInit = {},
  ) => {
    const res = await fetcher(
      new Request(`http://local/peers/${HOST}${path}`, {
        ...init,
        headers: token ? { authorization: `Bearer ${token}` } : {},
      }),
    );
    const text = await res.text();
    return { status: res.status, ...(text.startsWith("{") ? (JSON.parse(text) as Json) : {}) };
  };
  const call = (
    fetcher: (r: Request) => Promise<Response>,
    token: string | undefined,
    method: string,
    ...args: unknown[]
  ) =>
    at(fetcher, token, `/runtimes/alice/files/api/${method}`, {
      method: "POST",
      body: JSON.stringify({ args }),
    });
  // Alice's grant to Bob's machine: read commands, from that peer only
  const code = datalog`check if peer(${BOB_MACHINE});`.raw(
    'check if operation("run"), command($c), class($c, "read");',
  );
  const grant = attenuate(alice, code.source, code.params);
  return { h, alice, hub, peer, at, call, grant, stop };
}

test("a peer runs system.files/list with a granted token; refused without it, or off its machine", async () => {
  const { h, peer, call, grant, hub, stop } = await setup();
  const listed = await call(peer, grant, "run", ListFiles.id, { uri: "resource://notes" });
  expect(listed.status).toBe(200);
  expect(listed.value.entries.map((e: Json) => e.name)).toEqual(["a.md"]);

  // no grant: the edge refuses
  expect((await call(peer, undefined, "run", ListFiles.id, {})).status).toBe(401);
  // the grant allows reads only
  const write = await call(peer, grant, "run", WriteFile.id, {
    uri: "resource://notes/b.md",
    text: "x",
  });
  expect(write.status).toBe(403);
  // the grant used over plain HTTP, not from Bob's machine: refused
  const direct = await call(
    (r) => h.fetch(new Request(r.url.replace(`/peers/${HOST}`, ""), r)),
    grant,
    "run",
    ListFiles.id,
    {},
  );
  expect(direct.status).toBe(403);

  // no mesh membership: HTTPeers refuses before the platform
  const [hostLink2, strangerLink] = pairedLinks("peer-host-2", "peer-stranger");
  const stop2 = await servePlatform({ link: hostLink2, issuer: hub.mesh, edge: h.fetch });
  const stranger = peersFetch({ link: strangerLink });
  const res = await stranger(
    new Request("http://local/peers/peer-host-2/runtimes/alice/files/api/run", {
      method: "POST",
      headers: { authorization: `Bearer ${grant}` },
      body: JSON.stringify({ args: [ListFiles.id, {}] }),
    }),
  );
  expect(res.status).toBe(401);
  await stop();
  await stop2();
});

test("a runtime without system.peers, or one that does not list the peer, is not there for it", async () => {
  const bare = await setup({ expose: false });
  expect((await bare.call(bare.peer, bare.alice, "describe")).status).toBe(404);
  // the owner's own token, over plain HTTP, still works
  const own = await bare.h.fetch(
    new Request("http://local/runtimes/alice/files/api/describe", {
      method: "POST",
      headers: { authorization: `Bearer ${bare.alice}` },
      body: "{}",
    }),
  );
  expect(own.status).toBe(200);
  await bare.stop();

  const { h, peer, call, grant, stop } = await setup();
  expect((await call(peer, grant, "run", ListFiles.id, {})).status).toBe(200);
  await h.api("runtime", RT, "run", Unexpose.id, { peer: BOB_MACHINE, confirm: false });
  expect((await call(peer, grant, "run", ListFiles.id, {})).status).toBe(404);
  await stop();
});

test("an editor cannot expose the runtime: the list is the fragment's, not a setting", async () => {
  const { h, peer, call, grant, stop } = await setup({ expose: false });
  await h.api("runtime", RT, "install", PEERS);
  await h.api("runtime", RT, "share", "carol", "editor");
  const carol = await h.login("carol");
  const asCarol = (id: string, args: unknown) =>
    h.fetch(
      new Request("http://local/runtimes/alice/files/api/run", {
        method: "POST",
        headers: { authorization: `Bearer ${carol}` },
        body: JSON.stringify({ args: [id, args] }),
      }),
    );
  expect(
    (await asCarol(SetSetting.id, { key: "system.peers/peers", value: ["*"], scope: "workspace" }))
      .status,
  ).toBe(200);
  expect((await asCarol(Expose.id, { peer: BOB_MACHINE })).status).toBe(403);
  expect((await call(peer, grant, "run", ListFiles.id, {})).status).toBe(404);
  await stop();
});

test("only HTTP routes under the runtime's prefix cross: no old alias, no WebSocket", async () => {
  const { peer, at, grant, alice, stop } = await setup();
  const old = await at(peer, grant, "/api/runtime/run", {
    method: "POST",
    body: JSON.stringify({ name: RT, args: [ListFiles.id, {}] }),
  });
  expect(old.status).toBe(404);
  expect((await at(peer, alice, "/runtimes/alice/files/ws/runtime")).status).toBe(404);
  // discovery crosses: the host's, filtered for a peer, and the runtime's
  const host = await at(peer, grant, "/.well-known/host.json");
  expect(host.runtimes.routes).not.toContain("ws/{kind}");
  const doc = await at(peer, alice, "/runtimes/alice/files/.well-known/openapi.json");
  expect(doc.status).toBe(200);
  expect(doc.servers).toEqual([{ url: "/runtimes/alice/files" }]);
  await stop();
});

test("revoking the grant stops the next call; the owner's own token still works", async () => {
  const { alice, peer, call, grant, h, stop } = await setup();
  expect((await call(peer, grant, "run", ListFiles.id, {})).status).toBe(200);
  // only the owner revokes
  const bob = await h.login("bob");
  const post = (token: string, method: string, ...args: unknown[]) =>
    h.fetch(
      new Request(`http://local/runtimes/alice/files/api/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ args }),
      }),
    );
  expect((await post(bob, "revoke", grant)).status).toBe(403);
  expect((await post(alice, "revoke", grant)).status).toBe(200);
  expect((await call(peer, grant, "run", ListFiles.id, {})).status).toBe(401);
  expect((await post(alice, "run", ListFiles.id, {})).status).toBe(200);
  await stop();
});
