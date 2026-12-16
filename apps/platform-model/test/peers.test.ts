// N3 (the consolidated spec's §14): a runtime's entry points across HTTPeers. The platform's host
// is a peer; another peer calls /peers/<host>/api/runtime/… with its mesh membership (checked by
// HTTPeers) and a grant from the runtime's owner (checked by the runtime's authorizer, bound to the
// calling peer). Two peers in one process over MessageChannel links (httpeers-bridge/ports).

import { attenuate } from "@statewalker/core.access";
import { peersFetch, servePlatform } from "@statewalker/core.edge-peers";
import { localHost } from "@statewalker/core.host.node";
import { generateSigner, mintToken } from "@statewalker/httpeers-access/issuer";
import { pairedLinks } from "@statewalker/httpeers-bridge/ports";
import { datalog } from "@statewalker/webrun-biscuit";
import { expect, test } from "vitest";
import { catalog } from "../apps/catalog.ts";
import { ListFiles, WriteFile } from "../fragments/system.files/api.ts";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;
const RT = "alice/files";
const HOST = "peer-host"; // the platform's peer
const BOB_MACHINE = "peer-bob"; // another machine

async function setup() {
  const h = localHost(catalog, { debug: true });
  const alice = await h.login("alice");
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: "org.statewalker.app.files",
  });
  await h.api("runtime", RT, "run", WriteFile.id, { uri: "resource://notes/a.md", text: "# A" });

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
  const call = async (
    fetcher: (r: Request) => Promise<Response>,
    token: string | undefined,
    method: string,
    ...args: unknown[]
  ) => {
    const res = await fetcher(
      new Request(`http://local/peers/${HOST}/api/runtime/${method}`, {
        method: "POST",
        headers: token ? { authorization: `Bearer ${token}` } : {},
        body: JSON.stringify({ name: RT, args }),
      }),
    );
    return { status: res.status, ...((await res.json()) as Json) };
  };
  // Alice's grant to Bob's machine: read commands, from that peer only
  const code = datalog`check if peer(${BOB_MACHINE});`.raw(
    'check if operation("run"), command($c), class($c, "read");',
  );
  const grant = attenuate(alice, code.source, code.params);
  return { h, alice, hub, peer, call, grant, stop };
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
    new Request("http://local/peers/peer-host-2/api/runtime/run", {
      method: "POST",
      headers: { authorization: `Bearer ${grant}` },
      body: JSON.stringify({ name: RT, args: [ListFiles.id, {}] }),
    }),
  );
  expect(res.status).toBe(401);
  await stop();
  await stop2();
});

test("revoking the grant stops the next call; the owner's own token still works", async () => {
  const { alice, peer, call, grant, h, stop } = await setup();
  expect((await call(peer, grant, "run", ListFiles.id, {})).status).toBe(200);
  // only the owner revokes
  const bob = await h.login("bob");
  const post = (token: string, method: string, ...args: unknown[]) =>
    h.fetch(
      new Request(`http://local/api/runtime/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: RT, args }),
      }),
    );
  expect((await post(bob, "revoke", grant)).status).toBe(403);
  expect((await post(alice, "revoke", grant)).status).toBe(200);
  expect((await call(peer, grant, "run", ListFiles.id, {})).status).toBe(401);
  expect((await post(alice, "run", ListFiles.id, {})).status).toBe(200);
  await stop();
});
