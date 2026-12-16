// PROTOTYPE: the platform across HTTPeers (the consolidated spec's §14, N3). Only HTTP data
// crosses (Q5): the runtime's public API, the content route and MCP; the view connection
// (WebSocket) does not.
//
// The serving side (`servePlatform`): the platform's host is a peer. Each request a peer sends
// passes two checks:
//   1. HTTPeers' own (`withAccess`, @statewalker/httpeers-access): a mesh membership token
//      (`x-httpeers-token`, minted by the hub for that peer's id, bound to the transport's proven
//      peer) with a role the rules let call the platform;
//   2. the platform's (@statewalker/core.edge, then the runtime's authorizer): the token in
//      `Authorization`, with the fact `peer(<proven peer id>)` added. A grant is the owner's token
//      narrowed to one peer (`check if peer("…")`), so it is worth nothing off that machine.
// The calling side (`peersFetch`): `/peers/<peerId>/<path>` goes to that peer as `/<path>`, with
// this peer's membership token.
//
// Sources: httpeers README (FetchHandler, the mount, the identity headers), httpeers-bridge
// (`serveFetchOverLink`, `createRemoteOverLink`, `./ports`' paired links), httpeers-access
// (`withAccess`, `ruleSet`).

import { ruleSet, withAccess } from "@statewalker/httpeers-access";
import {
  createRemoteOverLink,
  type PeerLink,
  serveFetchOverLink,
} from "@statewalker/httpeers-bridge";
import { ANONYMOUS, lookupPeer, MESH_TOKEN_HEADER } from "@statewalker/httpeers-core";

/** The mesh's members may call the platform; everything else is the platform's to decide. */
const RULES = ruleSet({
  version: 1,
  rules: ['capability("platform:call") <- role("member");'],
  policies: ['allow if capability("platform:call");'],
});

/** Serves `edge` to the peers on `link` whose mesh (`issuer`, the hub's peer id) admits them.
 * `edge(request, peer)`: the platform's edge, told which peer the transport proved. */
export function servePlatform({
  link,
  issuer,
  edge,
}: {
  link: PeerLink;
  issuer: string;
  edge: (request: Request, peer: string) => Promise<Response>;
}): Promise<() => Promise<void>> {
  const dispatch = withAccess({
    issuer,
    rules: RULES,
    provenPeer: (request) => lookupPeer(request) ?? ANONYMOUS,
  })(async (request) => {
    const peer = lookupPeer(request);
    if (typeof peer !== "string") return Response.json({ error: "No peer" }, { status: 401 });
    return edge(request, peer);
  });
  return serveFetchOverLink({ link, dispatch });
}

/** A fetch for this peer: `/peers/<peerId>/<path>` is a call to that peer, carrying `membership`
 * (this peer's mesh token); any other path is a 404. */
export function peersFetch({
  link,
  membership,
}: {
  link: PeerLink;
  membership?: string;
}): (request: Request) => Promise<Response> {
  const remote = createRemoteOverLink({ link });
  return async (request) => {
    const url = new URL(request.url);
    const [, root, peerId, ...rest] = url.pathname.split("/");
    if (root !== "peers" || !peerId)
      return Response.json({ error: `No route ${url.pathname}` }, { status: 404 });
    const headers = new Headers(request.headers);
    if (membership) headers.set(MESH_TOKEN_HEADER, membership);
    const body = request.method === "GET" ? undefined : await request.arrayBuffer();
    return remote(
      decodeURIComponent(peerId),
      new Request(`http://peer.local/${rest.join("/")}${url.search}`, {
        method: request.method,
        headers,
        body,
      }),
    );
  };
}
