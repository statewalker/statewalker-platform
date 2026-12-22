// The mesh a host joined (statewalker/statewalker-platform#369): this peer's id and a fetch that
// reaches another peer's platform (`/runtimes/<user>/<name>/…` on that peer). A host's script
// joins it (the browser host's worker, a Node runner); fragments read it (file-sync's `GitMesh`).
// It is kept on `globalThis` under a registered symbol, not in a module variable: a Worker bundle
// that CellB imports into the same realm (a tab's worker) carries its own copy of this module, and
// must see the mesh its host's script joined.

export interface HostMesh {
  /** This peer's id on the mesh. */
  self: string;
  /** Reaches `peer`'s platform: the request's path is the other peer's edge's. */
  fetch(peer: string, request: Request): Promise<Response>;
}

const KEY = Symbol.for("statewalker.host-mesh");
type Holder = { [KEY]?: HostMesh };

/** Puts this host on a mesh; returns the function that takes it off. */
export function joinHostMesh(mesh: HostMesh): () => void {
  (globalThis as Holder)[KEY] = mesh;
  return () => {
    if ((globalThis as Holder)[KEY] === mesh) delete (globalThis as Holder)[KEY];
  };
}

/** The mesh this host joined, if any. */
export const hostMesh = (): HostMesh | undefined => (globalThis as Holder)[KEY];

/** A `HostMesh` over a `/peers/<peer>/…` fetch (`peersFetch`, `peerCallFetch`). */
export function meshOverPeersFetch(
  self: string,
  peersFetch: (request: Request) => Promise<Response>,
): HostMesh {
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
