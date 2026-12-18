// Machines on one HTTPeers mesh, each a Node host running the file-sync application (the app
// runtime in this process): what the tests and `node scripts/run.ts node` run. Each host serves
// its edge to the mesh (system.peers' `servePlatform`) and reaches the others with its membership
// (`peersFetch`), over MessageChannel links; each has its own file-sync fragment over its side of
// the mesh (`fileSync({ mesh })`), as a host's entry gives it with `joinMesh` on a real machine.

import "@statewalker/core.host.node/backends";
import { localHost } from "@statewalker/core.host.node";
import { fileSync } from "@statewalker/fragment.file-sync";
import type { MeshLink } from "@statewalker/fragment.file-sync/api";
import { peersMeshLink } from "@statewalker/fragment.file-sync/host";
import { generateSigner, mintToken } from "@statewalker/httpeers-access/issuer";
import { pairedLinks } from "@statewalker/httpeers-bridge/ports";
import { peersFetch, servePlatform } from "@statewalker/system.peers/host";
import { fileSyncApp } from "../application.ts";
import { catalogWith } from "../catalog.ts";

export type Host = ReturnType<typeof localHost>;

/** Machines `peer-<user>`, each with the runtime `<user>/file-sync` of its user; stop() ends the
 * links. */
export async function machines(users: string[]) {
  const hub = await generateSigner();
  const ids = users.map((u) => `peer-${u}`);
  const links: Record<string, MeshLink> = {};
  const hosts: Record<string, Host> = {};
  for (const [i, user] of users.entries()) {
    const id = ids[i] as string;
    hosts[user] = localHost(catalogWith(fileSync({ mesh: () => links[id] })));
  }
  const stops: (() => Promise<void>)[] = [];
  const outbound: Record<string, Record<string, (r: Request) => Promise<Response>>> = {};
  for (const [i, a] of ids.entries())
    for (const [j, b] of ids.entries()) {
      if (j <= i) continue;
      const [la, lb] = pairedLinks(a, b);
      for (const [self, other, link, user] of [
        [a, b, la, users[i]],
        [b, a, lb, users[j]],
      ] as const) {
        const host = hosts[user as string] as Host;
        stops.push(await servePlatform({ link, issuer: hub.mesh, edge: host.fetch }));
        const membership = await mintToken({
          signer: hub,
          sub: self,
          roles: ["member"],
          ttlMs: 3_600_000,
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
  /** Each user's runtime of the application, created on their machine. */
  for (const user of users)
    await hosts[user]?.api("runtime", `${user}/file-sync`, "create", {
      id: `${user}/file-sync`,
      owner: user,
      application: fileSyncApp.id,
    });
  return {
    hosts,
    links,
    stop: async () => {
      for (const s of stops) await s();
    },
  };
}
