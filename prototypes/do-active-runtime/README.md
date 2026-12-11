# Prototype: an active runtime that reactivates its fragments (throwaway)

For [statewalker/statewalker-root#720](https://github.com/statewalker/statewalker-root/issues/720)
on the map [statewalker/statewalker-root#715](https://github.com/statewalker/statewalker-root/issues/715).
This branch is never merged. The findings are in the root repository:
`subjects/platform/research/do-active-runtime-prototypes.md`.

## What it shows

A **runtime configuration** Durable Object (`RuntimeConfig`) references two **fragment
instances** (a files fragment and a markdown fragment), one per (configuration, fragment). When
the configuration wakes, it rebuilds its active runtime: a `Workspace` whose resource adapters,
commands and extensions come from the fragments. `Workspace` / `Project` / `Resource`
(`src/porcelain.js`) know nothing about Workers or DOs; the host (`src/host.js`) wires them.

| Variant | Wiring on wake (`wiring`) | Where the fragment runs (`placement`) |
|---|---|---|
| A, eager | `eager`: call `activate()` on every instance, register what it answers | `stub`: a DO of the configuration's project; `service`: a DO of the fragment's own project, through its `WorkerEntrypoint` |
| B, lazy proxies | `lazy`: register `Proxy` stand-ins from the manifests stored in the configuration; the link is made on the first call | the same |
| C, facets / dynamic Workers | either wiring | `facet`: the fragment's class bundled with the configuration's Worker, run with `ctx.facets`; `loader`: the fragment's code loaded by a Worker Loader, its class run as a facet |

Each run creates a configuration per combination from an application template, writes and reads a
resource's markdown view, puts everything to sleep (idle eviction or hibernation, then a process
restart or a page reload), and checks that the commands, adapters and extensions work again and
the data is there. A browser client page attaches to an active runtime, reads the markdown view
and writes it back. `runProbes` checks RPC behaviour across eviction.

## Layout

- `src/porcelain.js`: Workspace / Project / Resource, adapter factories, commands, extensions.
- `src/fragments.js`: the two fragments: manifest, in-process client part, server half.
- `src/host.js`: the wiring, eager or lazy (Proxy stand-ins).
- `src/instance.js`: the fragment instance class (DO, facet or loaded class).
- `src/worker.js`: `RuntimeConfig`, the links per placement, `FragmentApi`, `Router`, the RPC probes.
- `workerd/gen-config.mjs`: the `.capnp` config, three Workers in one workerd process.
- `cellb/*/wrangler.jsonc`, `cellb/node-server.mjs`: CellB's fragment host on Node or Bun.
- `web/`: CellB in Chromium: one project in a Dedicated Worker (`index.html`), and the browser
  fragment host (`fh/`: ServiceWorker, shard worker, page).
- `scenario.mjs`, `run-*.mjs`, `run-all.sh`, `report.mjs`: the runs; `results/` their output.

## Run

```sh
npm install            # workerd 1.20261209.1, @statewalker/cellb 0.24.2, esbuild
./run-all.sh           # every runtime; results/*.json, results/*.log
node run-cellb-browser-fh.mjs   # the service placement in the browser fragment host
node report.mjs        # the tables of the report
```

Chromium comes from a preinstalled Playwright (`PLAYWRIGHT=/path/to/playwright/index.js`).
