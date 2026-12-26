# @statewalker/devkit.app.node

Builds, serves and tests an application from Node. It bundles the application for every host (Node, workerd, CellB, Cloudflare, a browser tab), serves its page while you work on it, and runs one test scenario on all the hosts. It also installs an application on a server of your own. It is a tool: the application itself never loads it.

## Provides

| Entry | What you use it for |
| --- | --- |
| `.` | `appBuilder(options)`: the application's builds. `servePage(options)`: a small web server for its page. `buildFragmentArchive`, `buildSharedModules`, `buildRuntimeRelease`, `buildRepositoryArchives`: fragments built to be installed at run time |
| `./hosts` | `runOnHost(app, host, scenario)`: runs a scenario on one of the `HOSTS`. `serve(app, host, port)`: serves the application for a person. `serverCommand(app, args)`: installs, starts, backs up and restores it on a server. `pageScreenshots(app, shots)`: pictures of its page |

| Host | What runs |
| --- | --- |
| `node` | The runtime in this process |
| `workerd` | A real `workerd serve` |
| `cloudflare` | The Cloudflare deployment, under `wrangler dev` |
| `cellb` | CellB on Node |
| `bun` | CellB on Bun |
| `browser` | The runtime inside a tab of a headless Chromium |

[The devkit.app.node reference](../../docs/reference/devkit.app.node.md) lists what each build writes, the options and the helpers for scenarios.

## Requires

- Node 24. For the `bun` host, Bun.
- In the application: `workerd` for the `workerd` host, `wrangler` for `cloudflare`, and a Chromium that Playwright can find for `browser` and for screenshots.
- `rolldown` (the bundler), `@statewalker/cellb`, and the packages of the hosts.

Packages are looked up from the application's folder, so it decides their versions.

## Use

An application follows a few conventions:

| File | Is |
| --- | --- |
| `catalog.ts` | Its list of fragments |
| `src/hosts/entry-workerd.ts`, `entry-node.ts`, `entry-browser.ts` | Its Worker on each kind of host |
| `web/main.tsx`, `web/styles.css`, `web/index.html` | Its page |
| `web/cellb-host.ts` | Its host in a browser tab |
| `web/assets/` | Its logo, icons and fonts (optional) |
| `wrangler.jsonc` | Its Worker's configuration, which CellB reads |

### Build it

```ts
// scripts/build.ts
import { appBuilder } from "@statewalker/devkit.app.node";
import type { HostApp } from "@statewalker/devkit.app.node/hosts";
import { catalog } from "../catalog.ts";

const root = new URL("..", import.meta.url).pathname;
const builds = appBuilder({
  root,
  catalog,
  // the folder with a fragment's index.ts
  fragmentFolder: (id) => new URL(`../fragments/${id}/src`, import.meta.url).pathname,
  // files the page loads at run time: SQLite, for the browser host
  vendor: [{ from: "@sqlite.org/sqlite-wasm", files: /^sqlite3\.wasm$/, to: "." }],
});

export const app: HostApp = { root, name: "notes", catalog, ...builds };

await builds.buildWorkerd(); // workerd/worker.js and workerd/worker-node.js
await builds.buildWeb(); // web/build/
```

### Serve it

```ts
import { serve } from "@statewalker/devkit.app.node/hosts";

await serve(app, "node", 8080); // http://127.0.0.1:8080
```

### Test it on every host

```ts
import assert from "node:assert/strict";
import { HOSTS, runOnHost } from "@statewalker/devkit.app.node/hosts";

for (const host of HOSTS) {
  await runOnHost(app, host, async ({ api, restart }) => {
    const id = "alice/notes";
    await api("runtime", id, "create", { id, owner: "alice", application: "notes" });
    await api("runtime", id, "run", "org.example.counter/add", { by: 2 });
    await restart();
    assert.equal(await api("runtime", id, "run", "org.example.counter/add", { by: 1 }), 3);
  });
}
```

`apps/template` is a complete application made this way, and the one to copy.

## Architecture

![appBuilder reads an application's catalog, host entries and page, and writes one bundle for each kind of host; runOnHost starts a host and runs one scenario on it](../../docs/diagrams/core/devkit.svg)


- **The fragments decide the build.** The catalog says which client halves, workflows and assets exist, and the builder bundles those. Adding a fragment to an application changes no build script.
- **A scenario sees one interface.** On every host it gets the same calls, connections and restart. A scenario that passes on Node and fails on workerd has found a real difference between them.
- **Hosts are real.** `node` and `cellb` run in this process; the others are processes or browsers of their own, each on a free port.
- **The scenario entry is separate.** `./hosts` loads browsers and servers; `.` only builds.

## Test

`pnpm test`:

- **Builds**: assets copied, a missing one refused, the page's parts, and the schema libraries each fragment's bundle carries.
- **The page's server**: it serves the page's folder and nothing outside it, and passes on requests and connections. The origins untrusted code runs on (`sbx-<id>.localhost`) get the files only, under a policy with no network, frames or workers.
- **Fragments installed at run time**, on workerd, CellB, in a browser tab and under `wrangler dev`: install, upgrade, restart, remove, and workflows that finish on the code they started with.

The hosts are also tested by every application's own scenario.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Tooling**, beside the layers: builds and runs applications on every host; never loaded by one.

- Builds on: [`core.host`](../core.host), [`core.host.node`](../core.host.node), [`core.host.workerd`](../core.host.workerd), [`core.sdk`](../core.sdk).
- Used by: [`apps/assistant`](../../apps/assistant), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/file-sync`](../../apps/file-sync), [`apps/files`](../../apps/files), [`apps/notes`](../../apps/notes), [`apps/peershare`](../../apps/peershare), [`apps/processes`](../../apps/processes), [`apps/sandbox`](../../apps/sandbox), [`apps/template`](../../apps/template).
<!-- layer:end -->
