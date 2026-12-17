# @statewalker/core.edge

The platform's one edge, host-free: sign-in (the development issuer), the gateway's token check, the app runtime's public methods, the content route, the WebSocket upgrades and the runtime's MCP server. Every host answers through it.

## Provides

- `edge(request, env, peer?)`: the routes `POST /auth/dev-login` (only when `AUTH_DEV` is `"1"`), `POST /api/runtime/<method>` (public methods only), `GET`/`PUT /api/runtime/content`, `POST /api/runtime/attach`, the upgrades `/ws/runtime|events|storage/<name>`, `POST /mcp/<user>/<name>` (the runtime's `mcp`-exposed commands as an MCP server, `src/mcp.ts`, reached only through `edge`), and `POST /debug/<kind>/<method>` (only when `DEBUG_API` is `"1"`). Every `/api`, `/ws` and `/mcp` route needs a token: none, a forged or an expired one is a 401; the app runtime then authorizes the request (403).

## Requires

- `@statewalker/core.access` (`bearer`, `verifyToken`, `issueToken` for the development issuer).
- `@statewalker/core.app-runtime` (the cells' `Env`, the RPC's public methods, connection paths).
- The Fetch API (`Request`, `Response`): any host.

## Use

A host passes its requests and its `Env` (the `RUNTIME`, `FRAGMENT` and `PROFILE` namespaces): `fetch: (request, env) => edge(request, env)`. `@statewalker/core.host.workerd`'s Worker and `@statewalker/core.host.node`'s `localHost` do so.

## Test

`tests/edge.test.ts`: unknown routes, the token requirement, public and non-public methods, the dev and debug switches, no WebSocket across peers, MCP `tools/list`; `tests/entry.test.ts`: the entry exports `edge` alone. More in `apps/platform-model/test/edge.test.ts` and `mcp.test.ts`. `pnpm test`.
