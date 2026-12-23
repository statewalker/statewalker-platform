---
title: Runs everywhere
description: "The same application code in a browser tab (CellB), on a server (Node, CellB or workerd), between peers of a mesh, and in the cloud (Cloudflare or self-hosted workerd): what differs per host, and what never does."
agentSummary: "Isomorphism: an application is one Worker (the three Durable Object classes and the edge over the application's catalog) that runs unchanged on every host: in a browser tab (CellB, a Durable Objects runtime for Workers code in Node, Bun and browsers, here in the page's Dedicated Worker with SQLite on OPFS), on a server (in-process Node for tests, CellB on Node or Bun, or workerd), in the cloud (Cloudflare, where each fragment with a server part becomes a Worker of its own, or self-hosted workerd), and in a mesh of peers (any host serves its edge to the members of an HTTPeers mesh; `system.peers` lists who may reach a runtime). The fragments' code, the objects' methods, the URLs, MCP, tokens and access are the same everywhere; only where storage lives, which files backends exist, how objects sleep and host bindings differ. Each application has one scenario that CI runs on every host it targets (six for the template: Node, workerd, Cloudflare under wrangler, CellB on Node, CellB on Bun, a browser), and the page runs it in the reader's tab."
---

An application on the platform is one Worker: the platform's three Durable Object classes and its
edge, over the application's catalog of fragments. That Worker runs, unchanged, on every host
the platform has. (On Cloudflare the deployment splits it: each fragment with a server part gets a
Worker of its own, generated from the same code.)

| Host | What runs it | Durable Object storage | Files a mount can use |
| --- | --- | --- | --- |
| **Node, in process** | `core.host.node`'s `localHost`: the three objects on CellB in one process, for tests and development | `node:sqlite` | SQLite, a directory |
| **workerd** | `workerd serve`, the open-source Workers runtime, self-hosted | workerd's SQLite | SQLite |
| **Cloudflare** | Cloudflare Workers; each fragment with a server part is a Worker of its own | Cloudflare's | SQLite |
| **CellB on Node** and **on Bun** | [CellB](https://cellb.dev/), a Durable Objects runtime that runs Workers code in Node, Bun and browsers; here in a server process | CellB's SQLite | SQLite, a directory |
| **A browser tab** | CellB in the page's Dedicated Worker (`core.host.browser`) | SQLite in WebAssembly, in the origin's private file system (OPFS) | SQLite, OPFS, a folder the user picks |

On every host an application can also add S3 buckets ([`system.s3`](/modules/fragments/system.s3/)),
and an open page can lend its runtime its private storage and the folders the user picked.

A mesh of peers needs no host of its own. [HTTPeers](https://github.com/statewalker/httpeers) is a
network of peers that reach each other's HTTP servers, and any host above can serve its applications
to the members of such a mesh (with `system.peers/mesh`, a library outside the core). A runtime
admits only the peers its `system.peers` fragment lists.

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

- **Where storage lives**: the table above. A fragment never sees it: it asks for its `state`,
  SQL tables, or `files(spec)`.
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

Press **Run** to run that file, unchanged, on a seventh host: this tab. The platform's three Durable
Object classes and its edge run on CellB in this page. Each object has its own SQLite database, in
memory. Two pieces stand in for Node's: SQLite compiled to WebAssembly instead of `node:sqlite`, and
a small `assert` of the site's own. The jobs of its last steps run on workerd's Workflows engine. It
takes a few seconds.

```js cell run
import { startTabHost } from "@site/lib/tab-host.ts";
import { templateScenario } from "../../apps/template/scripts/scenario.ts";

const host = await startTabHost();
const lines = [];
await templateScenario(host, (line) => lines.push(line.trim()));
display(html`<p><strong>The scenario passed in this tab.</strong></p><pre>${lines.join("\n")}</pre>`);
```

## The same answers, on workerd and in this tab

The scenario checks what a host must do. This compares answers byte for byte. The left column is a
run of the template application on workerd, recorded by
[`site/scripts/record-workerd.ts`](https://github.com/statewalker/statewalker-platform/blob/main/site/scripts/record-workerd.ts):
eight requests through workerd's edge, the JSON API and MCP among them, and every answer as it
came back. Press **Run in this tab** to send the same requests to the same code on CellB, here.
A test runs the same comparison on every pull request that touches the site, so a change that
moves an answer is seen.

<div class="swp-live" style="--swp-live: 47rem; --swp-live-phone: 60rem">
<p class="swp-live-wait" role="status">Starting the platform in this tab…</p>
<noscript><p>This example runs in your browser and needs JavaScript. It would show eight requests, and whether this tab answers each as workerd did.</p></noscript>

```js cell
import { isomorphism } from "@site/lib/demos/isomorphism.tsx";

display(await isomorphism());
```

</div>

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

Next: [Elements](/elements/), what you write and where it goes.
