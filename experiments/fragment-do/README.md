# Experiment: a generic FragmentDO, and the limits of each host

PROTOTYPE, not for merging (statewalker/statewalker-root#974). One Worker, deployed once, runs
fragments uploaded at run time: a generic Durable Object class, `FragmentDO`, loads one fragment's
server half per object with **one** Worker Loader dynamic worker and runs it in a facet, and the app
runtime's object loads one more for the core and the runtime halves. The same scenario runs on
workerd, CellB on Node and CellB in the browser, and a second runner steps the number of
object+facet pairs up to 10,000 to find each host's limits. The numbers are in statewalker-root's
`subjects/platform/research/fragment-do-limits.md`.

## Provides

- `worker/supervisor.mjs`: the generic Worker, reused from `../dynamic-fragments/workerd/`.
  - `FragmentDO`: named `<runtime>/<fragment>[:<key>]`; code id `<fragment>@<hash>` from the
    `Store`; forwards `call`, `fetch` and the alarm (the facet's `setAlarm` goes to its supervisor
    through `Alarms`, which the facet calls with its own `ctx.id`, since keyed instances share one
    dynamic worker); aborts and restarts the facet when the hash changes.
  - `AppRuntimeDO`: code id `runtime@<repository version>`; the vendor map plus the repository's
    archives, with a main that `import()`s them.
  - `Store`: archives by fragment id and hash; "loose" archives (the limits' variants) leave the
    repository version alone.
  - `Probe` and the `/admin/*` routes: the limits' bursts, CPU, fan-out (development only).
- `fragment/`: the test fragment `org.example.counter`: a counter in its instance's SQLite, `burn`
  (CPU for N ms), `write` (M KB into its own table), `arm` and `alarm`, and a runtime half with one
  adapter (`Counter`) that calls its main or keyed instance.
- `build.mjs`: the vendor map and the fragment alone (with `../dynamic-fragments`' scripts), v2,
  the supervisor Worker, and the browser host's files in `dist/web/`.
- `hosts/hosts.mjs`: the three hosts behind one interface (`start`, `stop`, `request`, `memory`).
- `scenario.mjs <host>`: install, restart, upgrade, remove, keyed instances.
- `limits.mjs <host>`: cold start, CPU, many pairs of one code, many codes, eviction, fan-out.
- `runtime500.mjs <host>`: up to 500 distinct fragments installed in ONE app runtime on one host,
  each called through its command (the realistic load, no distribution).
- `cluster.mjs <workerd|cellb|mixed|cellb-browser>`: the Worker on 3–4 nodes sharing one RustFS
  bucket (workerd's experimental cluster, `cellb serve --format workerd`, and Chromium tabs joined
  through the page server's relay `/cluster` and S3 proxy `/s3`): where the objects run, each
  node's memory, a clean leave and a kill. `hosts/cellb-cluster-host.mjs` is the tab's node.
- `failover/` (statewalker/statewalker-root#978): placement by rendezvous hashing, draining moves,
  fast failover by fencing a dead node's record, notifications to the app runtime's links, and the
  fencing test that kills nodes during writes; `cluster.mjs --lease-ttl MS` for CellB's lease.
  See `failover/README.md`.
- `archives.mjs`: v1 and the generated variants (another id and constant, so another code id).
- `patch-cellb-500.mjs`: a LOCAL patch of the installed CellB, to measure only, for
  statewalker/cellb.dev#500 (`facets.abort` keeps the old class) and statewalker/cellb.dev#501
  (the browser's loader does not link a bare import of the map), and, with `CELLB_IN_REALM=1`,
  loaded code in the host's realm on Node (statewalker/cellb.dev#502). `--revert` undoes it.
- `results/`: the runs the research note quotes.

## Use

```sh
pnpm --filter "@statewalker/experiment.fragment-do..." run build   # the packages' dist
cd experiments/fragment-do
node patch-cellb-500.mjs     # CellB only, until cellb.dev#500 and #501 are fixed
node build.mjs               # rebuild after patching: the browser host bundles CellB
node scenario.mjs workerd    # or cellb, browser
node limits.mjs workerd      # or cellb, browser; --max 1000, --max-codes N, --only one,codes,fanout
node limits.mjs workerd --dw --only one,codes   # the same on plain Dynamic Workers (no DO, no facet)
node runtime500.mjs workerd  # or cellb, browser
node cluster.mjs workerd     # or cellb, mixed, cellb-browser; downloads RustFS 1.0.3 (RUSTFS_BIN)
node patch-cellb-500.mjs --revert
```

## Test

`scenario.mjs` ends with `OK` or throws at the step that failed. Without the patch, CellB fails at
the first code change (`results/cellb-without-500-fix.txt`) and the browser at the first install.
`limits.mjs` records every step, including the first failure, in `results/limits-<host>.{txt,json}`.

## Layer

None. An experiment over core.host.workerd, core.host.browser, core.app-runtime and CellB.
