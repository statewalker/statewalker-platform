# Experiment: fragments loaded at run time

PROTOTYPE, not for merging. Can a fragment be built alone and loaded, upgraded and unloaded in a
running host without rebuilding the application? `org.statewalker.hello` is left out of every
host's catalog here and brought in at run time. The findings are in statewalker-root's
`subjects/platform/research/runtime-loaded-fragments.md`.

## Provides

- `build-fragment.mjs <fragment dir> <out dir>`: the fragment alone as an archive, with
  `fragment.json`, `runtime.<hash>.js` and `client.<hash>.js`. Every bare import stays external.
- `node/`: the Node host's loader. `fragment-loader.mjs` puts an archive's runtime half in the
  live catalog and takes it out, and `hooks.mjs` resolves the archive's bare imports to the
  host's own packages. `run.mjs` is the scenario.
- `workerd/`:
  - `probe.sh` and `probe-supervisor.js`: what a facet can be.
  - `build-vendor.mjs`: the shared packages as a Worker Loader modules map, named by specifier.
  - `supervisor.mjs`: the app runtime's Worker as supervisors over facets, holding no fragment code.
  - `run.mjs`: the scenario on workerd, or `HOST=cellb` for CellB on Node.
- `facets/`: each fragment in a facet of its own, the runtime routing proxies (Mikhail's model,
  2026-12-20). `fragments.mjs` holds the real markdown adapters over a files fragment, written once.
  `facet-host.mjs` places them in the runtime's facet or in their own, and checks `requires` and the
  principal. `supervisor.mjs` and `run.mjs` run the benchmark, the access probes and the CPU check
  (`HOST=cellb` for CellB).
- `browser/run.mjs`: the client half loaded by URL in a page whose import map shares the kernel.
- `results/`: the runs the research note quotes.

## Use

```sh
pnpm --filter "@statewalker/experiment.dynamic-fragments..." run build   # the packages' dist
cd experiments/dynamic-fragments
./run.sh                     # builds hello v1 and v2, then the Node scenario
node workerd/run.mjs         # workerd: supervisors + facets
HOST=cellb node workerd/run.mjs
./workerd/probe.sh           # the facet questions alone
node browser/run.mjs         # the client half in Chromium
node facets/run.mjs          # facet per fragment: latency, access probes, parallelism
HOST=cellb node facets/run.mjs
```

## Test

Each scenario ends with `OK` or throws at the step that failed. CellB fails at the first code
change until `facets.abort` lets the next `get()` start a new class (see the note).

## Layer

None. An experiment over core.host.node, core.host.workerd and core.app-runtime.
