# @statewalker/core.host

The app runtime itself: what loads an application's fragments, runs their commands, keeps their views in sync on every connected page, and answers HTTP and MCP requests. It is written as plain classes that need only a SQLite storage and a way to call each other, so every host (Node, workerd, Cloudflare, a browser tab) runs the same code. You need this package to build a host or to talk to a runtime; to run an application, use one of the hosts.

## Provides

| Entry | What it holds |
| --- | --- |
| `.` | The cells a host runs, each one a Durable Object: `RuntimeCell`, `FragmentCell`, `ProfileCell`, `ArchiveStoreCell`, and `Env`, how they reach each other; `dispatch` and `METHODS`, what each may be asked; the view hub `RuntimeViews`; the `sqlite` storage; the classes that run fragments' Workflows |
| `./edge` | `edge(request, env, peer?)`: the one HTTP entry. JSON API, files, WebSockets, MCP, fragments' own routes, OpenAPI |
| `./page` | A page's end of its connection to the runtime, without the cells: the paths to call (`apiPath`, `contentPath`, `connectionPath`) and `servePageFiles`, which serves storages only the browser holds |
| `./facet` | The part of a fragment instance that runs beside code loaded at run time (`ServerFacetCell`) |
| `./testing` | `Subscriber`, a client of the view hub for tests, and `flowsFragment`, a fragment with a Workflow for testing a host. `testApplicationOn` and `upgradeKeepsOn`, the test application and the upgrade test for any host: `core.host.node` binds them to its own |

Reference: [the cells, commands and jobs](../../docs/reference/core.host.md), [the HTTP API](../../docs/reference/http-api.md), [loading fragments at run time](../../docs/reference/run-time-loading.md).

## Requires

- A host that gives each cell its own SQLite storage: [`core.host.node`](../core.host.node/README.md), [`core.host.workerd`](../core.host.workerd/README.md) or [`core.host.browser`](../core.host.browser/README.md).
- `@statewalker/core.sdk`: the fragments' model, tokens and access rules.
- `@statewalker/db-sqlite-do`, `@statewalker/webrun-files` with `webrun-files-rpc` and `webrun-files-sqlite`, and `@statewalker/webrun-views` (the A2UI protocol the view hub speaks).
- For `./edge`: the Fetch API and Web Crypto.

## Use

### Call a runtime over HTTP

Everything of the runtime `<user>/<name>` is under one address, `/runtimes/<user>/<name>/`. On a development host you sign in by name:

```sh
TOKEN=$(curl -s 127.0.0.1:8080/auth/dev-login -d '{"user":"alice"}' | jq -r .token)

# run a command by its id
curl -s 127.0.0.1:8080/runtimes/alice/template/api/run \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"args":["org.statewalker.hello/greet",{"name":"Ada"}]}'
# {"value":{"message":"Hello, Ada!","count":1}}
```

These addresses work with the template application (`cd apps/template && node scripts/run.ts serve`, then open its page once so that the runtime exists). An MCP client connects to `/runtimes/alice/template/mcp` with the same token.

### Build the addresses in code

```ts
import { apiPath, contentPath, runtimePrefix } from "@statewalker/core.host/page";

runtimePrefix("alice/files"); // "/runtimes/alice/files"
apiPath("runtime", "run", "alice/files"); // "/runtimes/alice/files/api/run"
contentPath("alice/files", "resource://notes/a.md"); // "/runtimes/alice/files/content?uri=…"
```

### Answer requests in a host

A host gives the edge every request, with the namespaces of its cells and its signing keys:

```ts
import type { Env } from "@statewalker/core.host";
import { edge } from "@statewalker/core.host/edge";

export default {
  // env: RUNTIME, FRAGMENT and PROFILE, AUTH_PUBLIC_KEY and AUTH_SECRET_KEY
  fetch: (request: Request, env: Env) => edge(request, env),
};
```

### Follow a view in a test

```ts
import { Subscriber } from "@statewalker/core.host/testing";

const tab = new Subscriber("tab", await app.connect()); // app: a testApplication
const { surfaceId } = await app.run(ShowHello);
await tab.until(() => tab.model(surfaceId)?.labels);
await tab.write(surfaceId, "/name", "Grace"); // type in the field
await tab.act(surfaceId, "greet"); // press the button
await tab.until(() => tab.model(surfaceId).message === "Hello, Grace!");
```

## Architecture

![The cells: the edge checks the token and calls the RuntimeCell, which holds access, commands, the view hub, jobs, and the registry with the workspace; it calls one FragmentCell per fragment and per key, the user's ProfileCell and an optional ArchiveStoreCell](../../docs/diagrams/core/cells.svg)


What a fragment contributes, and how its adapters, commands and views work together, is drawn in [core.sdk](../core.sdk/README.md#architecture). This package is what runs them:

- `RuntimeCell` is the app runtime. It builds the workspace from the installed fragments and keeps their adapters, commands and views in one registry.
- `FragmentCell` runs one fragment's server part. A runtime calls it over RPC when an adapter does.
- `ProfileCell` follows the user to all their runtimes: settings, sealed secrets, mounts.
- `ArchiveStoreCell` keeps fragments that can be installed while the application runs.

- **A cell is a class without a host.** It takes its storage, the catalog and the other cells' namespaces in its constructor. The host wraps it in a Durable Object of a few lines; that is all a new host has to write.
- **Cells sleep.** An idle cell is dropped from memory and rebuilt from its storage on the next call. Anything that must last is in SQLite, never in a field.
- **One list says who may call what.** `METHODS` names each cell's methods as public (the JSON API), internal (cell to cell), edge or debug. `dispatch` refuses anything else, the same way on every host.
- **Every request is checked twice.** The edge checks that the token is genuine. The runtime then decides what its user may do, with the access list and the path rules, and removes hidden files from what it answers.
- **Commands have one path.** A button, an agent's tool call, an HTTP request and another command all run through the same input check, access check, handler and result check.
- **Views live in the runtime.** The view hub holds each open view and sends every connected page the difference when it changes, so two tabs always show the same thing and an agent reads what a person sees.

`./edge` uses only the package's main entry, and nothing in the package uses `./edge`: a host can put another entry in front of the cells.

## Test

`pnpm test`, on Node:

- **The view hub**: one view on many connections, writes that reach the others, reconnects, members' private views.
- **The edge**: every route and its refusals, tokens, peers that are not who they say, the OpenAPI document, and the MCP server against the published MCP schema.
- **Jobs**: who sees and cancels them, waiting for a person's answer.
- **Server parts loaded at run time**, and the package's layering.

The cells run end to end in `core.host.node`'s tests and in every application's.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Runtime**, layer 2 of 7: what every host shares: the app runtime's cells (Durable Objects), their RPC, jobs, the view hub and the one HTTP entry (./edge).

- Builds on: [`core.sdk`](../core.sdk).
- Used by: [`core.host.browser`](../core.host.browser), [`core.host.node`](../core.host.node), [`core.host.workerd`](../core.host.workerd), [`core.shell.browser`](../core.shell.browser), [`devkit.app.node`](../devkit.app.node), [`apps/assistant`](../../apps/assistant), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/files`](../../apps/files), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/notes`](../../apps/notes), [`apps/peershare`](../../apps/peershare), [`apps/processes`](../../apps/processes), [`apps/research`](../../apps/research), [`apps/template`](../../apps/template).
<!-- layer:end -->
