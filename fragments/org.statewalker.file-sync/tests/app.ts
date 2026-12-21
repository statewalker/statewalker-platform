// The file-sync fragment's test application (statewalker/statewalker-root#861): two machines, each
// a Node host with a runtime of a minimal application (this fragment and what it needs:
// system.files, system.peers, org.statewalker.git, system.l10n, system.workbench), on one HTTPeers
// mesh: each host serves its edge to the mesh (system.peers' `servePlatform`) and reaches the
// other's with its membership (`peersFetch`), over MessageChannel links. Driven through each
// runtime's command API at the edge (core.host.node/testing's `testApplication`).

import "@statewalker/core.host.node/backends";
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.kernel";
import gitRuntime from "@statewalker/fragment.git";
import { server as gitServer } from "@statewalker/fragment.git/server";
import { generateSigner, mintToken } from "@statewalker/httpeers-access/issuer";
import { pairedLinks } from "@statewalker/httpeers-bridge/ports";
import filesRuntime from "@statewalker/system.files";
import { ReadFile, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import peersRuntime from "@statewalker/system.peers";
import { peersFetch, servePlatform } from "@statewalker/system.peers/host";
import peersPackage from "@statewalker/system.peers/package.json" with { type: "json" };
import { server as peersServer } from "@statewalker/system.peers/server";
import workbench from "@statewalker/system.workbench";
import type { MeshLink } from "../src/api.js";
import { peersMeshLink } from "../src/host.js";
import { fileSync } from "../src/index.js";
import { server } from "../src/server.js";

// the fragments' halves are built apart: each runtime half paired with its server part
const files = withServer(filesRuntime, filesServer);
const git = withServer(gitRuntime, gitServer);

// system.peers' halves are built apart: its runtime half, its server part, its version
const peers = withServer(peersRuntime, peersServer, { version: peersPackage.version });

// biome-ignore lint/suspicious/noExplicitAny: replies are any JSON
type Json = any;

/** A machine's runtime, as the tests drive it. */
export interface Machine {
  owner: string;
  host: ReturnType<typeof import("@statewalker/core.host.node").localHost>;
  run(command: { id: string } | string, args?: object): Promise<Json>;
  runAs(user: string, command: { id: string } | string, args?: object): Promise<Json>;
  call(method: string, ...args: unknown[]): Promise<Json>;
  connect(user?: string): Promise<Json>;
  write(uri: string, text: string): Promise<Json>;
  read(uri: string): Promise<string>;
}

async function machine(owner: string, mesh: () => MeshLink | undefined): Promise<Machine> {
  const app = await testApplication(
    [l10n, workbench, files, peers, git, withServer(fileSync({ mesh }), server)],
    {
      owner,
    },
  );
  const write = (uri: string, text: string) => app.run(WriteFile, { uri, text });
  const read = async (uri: string) => ((await app.run(ReadFile, { uri })) as { text: string }).text;
  return { ...app, owner, write, read };
}

/** Alice's and Bob's machines on one mesh (`peer-alice`, `peer-bob`), and Carol's, a member of
 * the mesh too, who was given nothing. */
export async function mesh(): Promise<{
  alice: Machine;
  bob: Machine;
  carol: Machine;
  links: Record<string, MeshLink | undefined>;
  stop: () => Promise<void>;
}> {
  const hub = await generateSigner();
  const ids = ["peer-alice", "peer-bob", "peer-carol"] as const;
  const links: Record<string, MeshLink | undefined> = {};
  const alice = await machine("alice", () => links["peer-alice"]);
  const bob = await machine("bob", () => links["peer-bob"]);
  const carol = await machine("carol", () => links["peer-carol"]);
  const machines = { "peer-alice": alice, "peer-bob": bob, "peer-carol": carol };
  const stops: (() => Promise<void>)[] = [];
  // a link between every two of them: each serves its edge on its side of the pair
  const outbound: Record<string, Record<string, (r: Request) => Promise<Response>>> = {};
  for (const a of ids)
    for (const b of ids) {
      if (a >= b) continue;
      const [la, lb] = pairedLinks(a, b);
      for (const [self, other, link] of [
        [a, b, la],
        [b, a, lb],
      ] as const) {
        stops.push(
          await servePlatform({ link, issuer: hub.mesh, edge: machines[self].host.fetch }),
        );
        const membership = await mintToken({
          signer: hub,
          sub: self,
          roles: ["member"],
          ttlMs: 600_000,
        });
        outbound[self] ??= {};
        outbound[self][other] = peersFetch({ link, membership });
      }
    }
  for (const self of ids)
    links[self] = {
      self,
      fetch: (peer, request) => {
        const via = outbound[self]?.[peer];
        if (!via) return Promise.resolve(new Response("No such peer", { status: 404 }));
        return peersMeshLink(self, via).fetch(peer, request);
      },
    };
  return {
    alice,
    bob,
    carol,
    links,
    stop: async () => {
      for (const s of stops) await s();
    },
  };
}
