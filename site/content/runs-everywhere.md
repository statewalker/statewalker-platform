---
title: Runs everywhere
description: "The same application code in a browser tab (CellB), on a server (Node, CellB or workerd), between peers of a mesh, and in the cloud (Cloudflare or self-hosted workerd): what differs per host, and what never does."
agentSummary: "Isomorphism: an application is one Worker (the three Durable Object classes and the edge over the application's catalog) that runs unchanged on every host: in a browser tab (CellB, a Durable Objects runtime for Workers code in Node, Bun and browsers, here in the page's Dedicated Worker with SQLite on OPFS), on a server (in-process Node for tests, CellB on Node or Bun, or workerd), in the cloud (Cloudflare, where each fragment with a server half becomes a Worker of its own, or self-hosted workerd), and in a mesh of peers (any host serves its edge to the members of an HTTPeers mesh; `system.peers` lists who may reach a runtime). The fragments' code, the objects' methods, the URLs, MCP, tokens and access are the same everywhere; only where storage lives, which files backends exist, how objects sleep and host bindings differ. Each application has one scenario that CI runs on every host it targets (six for the template: Node, workerd, Cloudflare under wrangler, CellB on Node, CellB on Bun, a browser), and the page runs it in the reader's tab."
---

An application on the platform is one Worker: the platform's three Durable Object classes and its
edge, over the application's catalog of fragments. That Worker runs, unchanged, on every host
the platform has. (On Cloudflare the deployment splits it: each fragment with a server half gets a
Worker of its own, generated from the same code.)

| Host | What runs it | Durable Object storage | Files a mount can use |
| --- | --- | --- | --- |
| **Node, in process** | `core.host.node`'s `localHost`: the three objects on CellB in one process, for tests and development | `node:sqlite` | SQLite, a directory |
| **workerd** | `workerd serve`, the open-source Workers runtime, self-hosted | workerd's SQLite | SQLite |
| **Cloudflare** | Cloudflare Workers; each fragment with a server half is a Worker of its own | Cloudflare's | SQLite |
| **CellB on Node** and **on Bun** | [CellB](https://cellb.dev/), a Durable Objects runtime that runs Workers code in Node, Bun and browsers; here in a server process | CellB's SQLite | SQLite, a directory |
| **A browser tab** | CellB in the page's Dedicated Worker (`core.host.browser`) | SQLite in WebAssembly, in the origin's private file system (OPFS) | SQLite, OPFS, a folder the user picks |

Between peers there is no separate host: any of these hosts can serve its edge to the members of
an [HTTPeers](https://github.com/statewalker/httpeers) mesh, a network of peers that reach each other's HTTP servers (`core.edge-peers`, a library outside the core), and a runtime
admits the peers its `system.peers` fragment lists.

## One Worker, three entry files

The template application's Worker for workerd and Cloudflare:

```ts src="apps/template/src/hosts/entry-workerd.ts"
```

For CellB on Node, the same Worker plus the Node files backends:

```ts src="apps/template/src/hosts/entry-node.ts"
```

In a browser tab, the same Worker plus the browser's files backends, started by one call in the
page:

```ts src="apps/template/web/cellb-host.ts"
```

## What differs, and what never does

**The same on every host:**

- the fragments' code, the application and its catalog;
- the three Durable Object classes and the methods each answers;
- the edge: the URLs under `/runtimes/<user>/<name>/`, the JSON API, MCP, OpenAPI, sign-in and
  the token check;
- access: the same tokens (Biscuit, signed tokens their holders can narrow), roles and path rules;
- the SQLite files backend, inside a fragment's own instance.

**What differs:**

- **Where storage lives**: the table above. A fragment never sees it: it asks for `kv`, SQL
  tables, or `files(spec)`.
- **Which files backends exist**: a directory needs a file system, OPFS a browser. An
  application imports the backends its hosts offer, in its entry files.
- **How objects sleep**: a process restarts, a page reloads, Cloudflare evicts.
- **Host bindings**: a fragment that needs more than its instance's context declares it
  (`bindings`, such as a Worker Loader); a host that has it gives it to that fragment only, and a
  host that does not leaves it undefined, so the fragment says what it cannot do there.
- **Cross-origin isolation**: an application that needs it (a fragment running a WebAssembly
  compiler with threads) says so once, `hosting.crossOriginIsolated`, and every host serving its
  page sends the headers.

## One scenario, every host

Each application has one scenario: what every host must do for it. CI runs it on each host the
application targets; the template's runs on six (Node, workerd, Cloudflare under wrangler, CellB on
Node, Bun, and a browser). This is the template's:

```ts src="apps/template/scripts/scenario.ts"
```

Press **Run** to run that file, unchanged, on a seventh host: this tab. The host below is
the platform's own app runtime and edge, with a namespace per Durable Object class as every host
has. The in-process Node host runs those classes on CellB; this tab calls the cells directly. The
one stand-in is storage: a Map in place of SQLite, so that the page needs no WebAssembly. The
`assert` the scenario imports is the site's own small one in place of Node's.

```js cell run
import { startTabHost } from "@site/lib/tab-host.ts";
import { templateScenario } from "../../apps/template/scripts/scenario.ts";

const host = await startTabHost();
const lines = [];
await templateScenario(host, (line) => lines.push(line.trim()));
lines.push("", "The scenario passed in this tab.");
display(html`<pre>${lines.join("\n")}</pre>`);
```

The host, in full:

```ts src="site/lib/tab-host.ts"
```

## Run it yourself

From the repository root, after `pnpm install`:

```sh
pnpm --filter "@statewalker/template.app^..." run build   # the packages the template uses
cd apps/template
node scripts/run.ts node       # or: workerd, cloudflare, cellb, bun, browser
pnpm serve browser             # the application in a tab, on CellB
```

Next: [the parts and how they meet](/elements/).
