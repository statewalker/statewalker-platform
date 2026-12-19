# @statewalker/core.edge

The one HTTP entry every host answers through: it checks the caller's token, routes requests to an app runtime's public methods, content, WebSockets, MCP server, HTTP commands and fragments' server halves, and serves sign-in for development. It uses only the Fetch API, so the same edge runs on Node, on workerd and in the browser.

## Provides

`edge(request, env, peer?)`, the entry's only export. Everything of app runtime `<user>/<name>` is under its one prefix, `/runtimes/<user>/<name>/`:

- `POST api/<method>` `{ args }`: the runtime's public methods only. `GET` / `PUT content?uri=…`: a resource's bytes. `POST attach`.
- `ws/runtime`, `ws/events`, `ws/storage`: the WebSocket upgrades.
- `POST mcp`: the runtime's `mcp`-exposed commands as an MCP server speaking [MCP 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28) (`src/mcp.ts`, reached only through `edge`; statewalker/statewalker-root#921). Its core is stateless: no `initialize` (a 2025 client is told the versions spoken here); each request carries its protocol version and the client's capabilities in `_meta`, and its version, method and tool name in the `MCP-Protocol-Version`, `Mcp-Method` and `Mcp-Name` headers. It answers `server/discover`, `tools/list` and `tools/call`. Every result names the server in `_meta`: the runtime's application (its id, title and version, from the runtime's `card`), never the platform (statewalker/statewalker-root#917). A tool's questions (`ask-user`, an approval under Ask) come back to a client that declares elicitation as an `input_required` result, each an `elicitation/create` form, with the runtime's sealed `requestState`; the client's retry brings the answers back.
- `POST commands/<id>`: a command exposed to `"http"`, its arguments the body; the reply is `{ value }`. `<method> http/<fragment id>/<path>`: a command's declared route (`http: { method, path }`), its arguments the path's parameters, the query's and the body's; the reply is the value. Both run through the runtime's `entry`, as the JSON API does.
- `<method> fragments/<id>/<path>`: the request, as data and without `Authorization` or `Cookie`, to fragment `<id>`'s server half (its `fetch`). The runtime authorizes it first (read for a GET or a HEAD, write otherwise); the server half's `{ status, headers, body }` is the response.
- `GET .well-known/openapi.json`: the runtime's OpenAPI document, filtered by the runtime to what the caller may call.

Outside the prefix: `GET /.well-known/host.json` (the host's bindings and limits, the runtimes' routes and how to sign in; with a valid token, who the caller is and the runtimes they may reach, each as its `card` `{ id, title, app, links }`; over a peer, only what crosses peers), `POST /auth/dev-login` (only when `AUTH_DEV` is `"1"`) and `POST /debug/<kind>/<method>` (only when `DEBUG_API` is `"1"`).

A request for a runtime is resolved to its route, then checked once, the same way for every route and on every host: no token, a forged or an expired one is a 401. The app runtime then authorizes the request with its path rules (403, or 404 for a hidden resource). No WebSocket crosses peers.

The old routes still answer as aliases for one release: `POST /api/runtime/<method>` `{ name, args }`, `GET` / `PUT /api/runtime/content?name=…&uri=…`, `/ws/<kind>/<name>`, `POST /mcp/<user>/<name>`.

`./peer`: a proven peer on a Worker host, whose `fetch(request, env)` takes no `peer` argument. The host's mesh server attests the peer HTTPeers proved with `attestPeer(request, peer, secret)`: the header `x-statewalker-peer` (`PEER_HEADER`) carries the peer, an expiry (`PEER_ATTESTATION_TTL`, 30 s) and an HMAC-SHA256 under the gateway's secret key (`AUTH_SECRET_KEY`, which only the host and its Worker hold) over its own context (`PEER_ATTESTATION_CONTEXT`, so no other signature of that key verifies as one, nor the reverse), the peer, the expiry, the method and the path with its query. `attestedPeer(request, secret)` reads it back. `edge` takes the peer from a valid attestation (an in-process `peer` argument wins), strips the header from every request, and answers 401 to one that does not hold: a request from outside cannot claim a peer.

## Requires

- `@statewalker/core.access`: `bearer`, `verifyToken`, and `issueToken` for the development issuer.
- `@statewalker/core.app-runtime`: the cells' `Env`, the RPC's public methods, connection paths.
- The Fetch API (`Request`, `Response`) and Web Crypto: any host.

## Use

```ts
import { edge } from "@statewalker/core.edge";

// env: the RUNTIME, FRAGMENT and PROFILE namespaces, AUTH_PUBLIC_KEY, AUTH_SECRET_KEY
const res = await edge(
  new Request("http://local/runtimes/alice/files/api/run", {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify({ args: ["system.files/list", { uri: "resource://notes" }] }),
  }),
  env,
);
```

A host passes every request with its `Env`: `fetch: (request, env) => edge(request, env)`. `@statewalker/core.host.workerd`'s Worker and `@statewalker/core.host.node`'s `localHost` do so; `system.peers` attests peers with `@statewalker/core.edge/peer`.

## Test

Node only, `pnpm test`:

- `tests/mcp.test.ts`: the MCP server against the 2026-07-28 specification's schema (`tests/mcp-2026-07-28.schema.json`): `server/discover`, `tools/list`, `tools/call` with its results, failures and input requests, and the errors (unsupported version, missing `_meta`, header mismatch, unknown method, the 2025 handshake).
- `tests/edge.test.ts`: unknown routes, the token requirement, public and non-public methods, the dev and debug switches, no WebSocket across peers, MCP `tools/list` and `server/discover` (the server named after the application), every route under the prefix and the old aliases, `commands/<id>`, `http/<fragment>/<path>`, `fragments/<id>/<path>`, the OpenAPI route and `host.json`.
- `tests/peer-attestation.test.ts`: an attested peer reaches the runtime; a forged, moved, re-queried, re-peered or expired attestation is a 401; a token's signature is no attestation and an attestation no token; the header never reaches the runtime.
- `tests/entry.test.ts`: the entry exports `edge` alone.

More end to end in `apps/files/tests/edge.test.ts`, `http.test.ts`, `forward.test.ts`, `discovery.test.ts` and `mcp.test.ts`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Edge**, layer 3 of 8: the one HTTP entry of every host: tokens, the JSON API, WebSockets, MCP, HTTPeers.

- Builds on: [`core.access`](../core.access), [`core.app-runtime`](../core.app-runtime).
- Used by: [`core.host.node`](../core.host.node), [`core.host.workerd`](../core.host.workerd), [`system.peers`](../../fragments/system.peers).
<!-- layer:end -->
