// The host's place on an HTTPeers mesh (statewalker/statewalker-root#861): what a host's entry
// gives the file-sync fragment, as files backends are registered by a host's entry. The host serves
// its edge to the mesh with system.peers' `servePlatform` and reaches other peers with its
// `peersFetch`; `joinMesh` hands the fragment this peer's id and that fetch.

import type { MeshLink } from "./api.js";

let current: MeshLink | undefined;

/** Puts this host on a mesh; returns the function that takes it off. */
export function joinMesh(link: MeshLink): () => void {
  current = link;
  return () => {
    if (current === link) current = undefined;
  };
}

/** The mesh this host joined, if any. */
export const hostMesh = (): MeshLink | undefined => current;

/** A `MeshLink` over system.peers' `peersFetch` (`/peers/<peer>/…` reaches that peer's edge). */
export function peersMeshLink(
  self: string,
  peersFetch: (request: Request) => Promise<Response>,
): MeshLink {
  return {
    self,
    fetch: async (peer, request) => {
      const url = new URL(request.url);
      const body =
        request.method === "GET" || request.method === "HEAD"
          ? undefined
          : await request.arrayBuffer();
      return peersFetch(
        new Request(`http://local/peers/${encodeURIComponent(peer)}${url.pathname}${url.search}`, {
          method: request.method,
          headers: request.headers,
          ...(body ? { body } : {}),
        }),
      );
    },
  };
}
