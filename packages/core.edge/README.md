# @statewalker/core.edge

The platform's one edge, host-free: sign-in (the development issuer), the gateway's token check, the app runtime's public methods, the content route, the WebSocket upgrades and the runtime's MCP server. Every host answers through it.

## Provides

- `edge(request, env, peer?)`. Everything of app runtime `<user>/<name>` is under its one prefix, `/runtimes/<user>/<name>/` (statewalker/statewalker-root#834): `POST api/<method>` `{ args }` (public methods only), `GET`/`PUT content?uri=…`, `POST attach`, the upgrades `ws/runtime|events|storage`, `POST mcp` (the runtime's `mcp`-exposed commands as an MCP server, `src/mcp.ts`, reached only through `edge`), `POST commands/<id>` (a command exposed to `"http"`, its arguments the body; `{ value }`) and `<method> http/<fragment id>/<path>` (a command's declared route, `http: { method, path }`, its arguments the path's parameters, the query's and the body's; the reply is the value). Both run through the runtime's `entry`, as the JSON API does. `<method> fragments/<id>/<path>` forwards the request to fragment `<id>`'s server half (its `fetch`) as data, without `Authorization` or `Cookie`; the runtime authorizes it first (read for a GET or a HEAD, write otherwise) and the server half's `{ status, headers, body }` is the response. `GET .well-known/openapi.json` is the runtime's OpenAPI document, filtered by the runtime to what the caller may call. Outside it: `GET /.well-known/host.json` (the host's bindings and limits, the runtimes' routes and how to sign in; with a valid token, who the caller is and the runtimes they may reach, each as its `card` `{ id, title, app, links }` from the runtime itself; over a peer, only what crosses peers), `POST /auth/dev-login` (only when `AUTH_DEV` is `"1"`) and `POST /debug/<kind>/<method>` (only when `DEBUG_API` is `"1"`). A request for a runtime is resolved to its route, then checked once, the same way for every route and on every host: none, a forged or an expired token is a 401; the app runtime then authorizes the request with its path rules (403, or 404 for a hidden resource).
- `./peer` (statewalker-platform#369): a proven peer on a Worker host, whose `fetch(request, env)` takes no `peer` argument. The host's mesh server attests the peer HTTPeers proved with `attestPeer(request, peer, secret)`: the header `x-statewalker-peer` (`PEER_HEADER`) carries the peer, an expiry (30 s) and the HMAC-SHA256 of its own context (`statewalker-peer-attestation/v1`, so no other signature of the gateway key verifies as one, nor the reverse), the peer, the expiry, the method and the path with its query under the gateway's secret key (`AUTH_SECRET_KEY`), which only the host and its Worker hold. `edge` takes the peer from a valid attestation (an in-process `peer` argument wins), strips the header from every request, and answers 401 to one that does not hold (another key, peer, method, path or query, expired, malformed, or a signature made for anything else): a request from outside cannot claim a peer.
- The old routes answer as aliases for one release: `POST /api/runtime/<method>` `{ name, args }`, `GET`/`PUT /api/runtime/content?name=…&uri=…`, `/ws/<kind>/<name>`, `POST /mcp/<user>/<name>`.

## Requires

- `@statewalker/core.access` (`bearer`, `verifyToken`, `issueToken` for the development issuer).
- `@statewalker/core.app-runtime` (the cells' `Env`, the RPC's public methods, connection paths).
- The Fetch API (`Request`, `Response`): any host.

## Use

A host passes its requests and its `Env` (the `RUNTIME`, `FRAGMENT` and `PROFILE` namespaces): `fetch: (request, env) => edge(request, env)`. `@statewalker/core.host.workerd`'s Worker and `@statewalker/core.host.node`'s `localHost` do so.

## Test

`tests/edge.test.ts`, `tests/peer-attestation.test.ts` (an attested peer reaches the runtime; a forged, moved, re-queried, re-peered or expired attestation is a 401, a token's signature is no attestation and an attestation no token; the header never reaches the runtime): unknown routes, the token requirement, public and non-public methods, the dev and debug switches, no WebSocket across peers, MCP `tools/list`, every route under the prefix and the old aliases, `commands/<id>`, `http/<fragment>/<path>`, `fragments/<id>/<path>`, the openapi route and host.json; `tests/entry.test.ts`: the entry exports `edge` alone. More in `apps/files/tests/edge.test.ts`, `http.test.ts`, `forward.test.ts`, `discovery.test.ts` and `mcp.test.ts`. `pnpm test`.
