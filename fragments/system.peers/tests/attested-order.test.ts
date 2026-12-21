// The attestation only says who the peer is (statewalker/statewalker-platform#369): the runtime's
// admit list (this fragment's `Peers`) and the owner's peer-bound grant still decide. A runtime of
// a test application with this fragment, reached as a Worker host reaches it: its edge without a
// peer argument, the peer attested in the request with the host's gateway key.

import { attenuate } from "@statewalker/core.app-runtime/access";
import { attestPeer } from "@statewalker/core.app-runtime/edge/peer";
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import { Expose, ListPeers } from "../src/api.js";
import runtime from "../src/index.js";
import { server } from "../src/server.js";

// its runtime half and its server part, built apart, paired as a host pairs them
const peers = withServer(runtime, server);

async function setup() {
  const app = await testApplication([peers], { owner: "alice" });
  const secret = String(
    (app.host as unknown as { env: { AUTH_SECRET_KEY: string } }).env.AUTH_SECRET_KEY,
  );
  const owner = await app.host.login("alice");
  // the owner's grant to one machine: read commands, from that peer only
  const grant = attenuate(
    owner,
    'check if peer("peer-bob"); check if operation("run"), command($c), class($c, "read");',
  );
  /** A call as a Worker host's mesh server makes it: the peer attested, no peer argument. */
  const asPeer = async (peer: string, token: string, command = ListPeers.id) =>
    (
      await app.host.fetch(
        await attestPeer(
          new Request(`http://local/runtimes/${app.runtime}/api/run`, {
            method: "POST",
            headers: { authorization: `Bearer ${token}` },
            body: JSON.stringify({ args: [command, {}] }),
          }),
          peer,
          secret,
        ),
      )
    ).status;
  return { app, grant, asPeer };
}

test("a validly attested peer the runtime does not admit is refused; once admitted it is let in", async () => {
  const { app, grant, asPeer } = await setup();
  expect(await asPeer("peer-bob", grant)).toBe(404);
  await app.run(Expose, { peer: "peer-bob" });
  expect(await asPeer("peer-bob", grant)).toBe(200);
});

test("an admitted, validly attested peer still holds only the grant made for it", async () => {
  const { app, grant, asPeer } = await setup();
  await app.run(Expose, { peer: "peer-eve" });
  await app.run(Expose, { peer: "peer-bob" });
  // Bob's grant from Eve's machine: the grant names another peer
  expect(await asPeer("peer-eve", grant)).toBe(403);
  // Bob's grant allows reads only
  expect(await asPeer("peer-bob", grant, Expose.id)).toBe(403);
  expect(await asPeer("peer-bob", grant)).toBe(200);
});
