# File sync

Share a folder with another peer and keep both copies in sync. The owner shares a folder from
the Sync view and gets a link; the other peer pastes it, joins, and each side's changes reach the
other through git over an HTTPeers mesh.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Application** `org.statewalker.app.file-sync`, "File sync", version 1.0.0.

**Fragments:** [`system.files`](../../fragments/system.files), [`system.l10n`](../../fragments/system.l10n), [`system.workbench`](../../fragments/system.workbench), [`system.help`](../../fragments/system.help), [`system.explorer`](../../fragments/system.explorer), [`system.peers`](../../fragments/system.peers), [`org.statewalker.git`](../../fragments/org.statewalker.git), [`org.statewalker.compare`](../../fragments/org.statewalker.compare), [`org.statewalker.peershare`](../../fragments/org.statewalker.peershare), [`org.statewalker.file-sync`](../../fragments/org.statewalker.file-sync).

**Opens on:** `system.explorer/show-explorer`, `org.statewalker.file-sync/show`.

**Hosts:** `node`, `browser`.
<!-- provides:end -->

Its fragments: the files, the explorer, [`system.peers`](../../fragments/system.peers) (which
peers may reach the runtime), [`org.statewalker.git`](../../fragments/org.statewalker.git) (the
history and its view), [`org.statewalker.peershare`](../../fragments/org.statewalker.peershare)
and [`org.statewalker.file-sync`](../../fragments/org.statewalker.file-sync), which shares a
folder with one peer of an HTTPeers mesh and keeps both sides even with git (commit, pull with a
merge, push; a line both changed is a conflict left for a person).

- **A shared folder** is a Project: a folder with `.project/manifest.json` (or one the runtime configuration declares) in any Mount; the Mount is only where its storage attaches.
- **Who may sync what:** only the owner shares; a share's link holds a grant narrowed to that peer and to pulling (or pulling and pushing), and answers only for that share; path rules hold on the sharer's side; agents get only the list.

Its page opens on the explorer and the Sync view. `node scripts/run.ts screenshots` takes its
views at deviceScaleFactor 2: on the browser host [at start](tests/screenshots/1-start.png) (the
tab's host is on no mesh) and [at phone width](tests/screenshots/4-phone.png); in use on the
Node hosts, [Alice's view after sharing](tests/screenshots/2-alice-shared.png) (the link shown
once) and [Bob's after a join and two syncs](tests/screenshots/3-bob-synced.png) (Alice's and
his files in his explorer, "In sync."). The Sync view is A2UI drawn by the platform's renderer
with the shadcn kit; the explorer is A2UI. Gaps: the link runs past the view's edge; Mode
is a text field, not a choice, and there is no Copy button nor translation yet.

## Requires

- Node 24 and pnpm (through corepack: `corepack enable`).
- The workspace packages it imports, built first: `pnpm --filter "@statewalker/file-sync.app^..." run build`.
- Chromium for `node`, `browser` and `screenshots`: the machine's Chrome if there is one, else
  Playwright's (`pnpm exec playwright-core install chromium`); `CHROME=/path` picks another.
- For two tabs to sync, a mesh: the page joins one when it names a mesh configuration beside the
  build (`?mesh=<file>.json`). `node scripts/run.ts browser` writes one per tab and runs a relay
  on the loopback.

## Use

```sh
pnpm --filter "@statewalker/file-sync.app^..." run build   # the packages it uses, from the root
cd apps/file-sync
pnpm build            # workerd/ and web/build/, with PeerShare's session origins
pnpm serve            # its page, the app runtime in this process; `pnpm serve browser`: CellB in the tab
pnpm test             # two peers through the commands, on Node hosts
pnpm node             # two peers' pages in Chromium, each on its own Node host
pnpm browser          # its layout, then two peers in two tabs on one mesh, on the browser host
pnpm screenshots      # its views into tests/screenshots/
```

`pnpm serve [node|cellb|browser] [port]` serves its page for a person, on port 8080 unless given.

## Test

- `tests/file-sync.test.ts`: its layout; two peers share a folder through the commands: Bob joins, his changes (a new folder too) reach Alice's folder, hers reach his, his commit is in her git log, and once she ends the share his sync is refused and nothing reaches her.
- `tests/build.test.ts`: the build makes the Worker for each host and the page.
- `node scripts/run.ts node` (the CI job `file-sync (node)`), [scripts/file-sync.ts](scripts/file-sync.ts): Alice's and Bob's machines, each a Node host serving the page on its own port, on one HTTPeers mesh. Alice shares a folder from her Sync view (the link shows there); Bob pastes it into his and joins, and Alice's files show in his explorer; his new file reaches hers after his Sync, and hers reaches him after his next.
- `node scripts/run.ts browser` (the CI job `file-sync (browser)`): its page on the browser host opens on the explorer and the Sync view, on no mesh; then [scripts/browser-mesh.ts](scripts/browser-mesh.ts): a circuit relay on the loopback, the runner as the mesh's hub (a key and a membership per tab, in `mesh-<user>.json` beside the build), two browser contexts each with its runtime in its tab. Alice shares a folder from her Sync view, Bob joins it across the relay, and each one's change reaches the other, seen in their explorer.

The `tests/` files run on Node in the `ci` job. Its fragment is also tested through its commands
on a test application of its own (`fragments/org.statewalker.file-sync/tests/`): conflicts, read
shares, another peer with a stolen link, an ended share, the owner-only share, the agents'
tools, the Sync view per member.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Applications**, layer 7 of 7: configurations of fragments, each with its hosts, its page and its tests.

- Builds on: [`core.host.browser`](../../packages/core.host.browser), [`core.host.node`](../../packages/core.host.node), [`core.host.workerd`](../../packages/core.host.workerd), [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`devkit.app.node`](../../packages/devkit.app.node), [`org.statewalker.compare`](../../fragments/org.statewalker.compare), [`org.statewalker.file-sync`](../../fragments/org.statewalker.file-sync), [`org.statewalker.git`](../../fragments/org.statewalker.git), [`org.statewalker.peershare`](../../fragments/org.statewalker.peershare), [`system.explorer`](../../fragments/system.explorer), [`system.files`](../../fragments/system.files), [`system.help`](../../fragments/system.help), [`system.l10n`](../../fragments/system.l10n), [`system.peers`](../../fragments/system.peers), [`system.workbench`](../../fragments/system.workbench).
- Used by: nothing.
<!-- layer:end -->

## Layout

```
application.ts          fileSyncApp: its fragments, brand and layout
catalog.ts              what its hosts can run; catalogWith(fileSync({ mesh })) for machines in one process
src/hosts/entry-*.ts    the Worker per host: workerd (and Cloudflare), CellB on Node, CellB in a tab
wrangler.jsonc          the Worker's Durable Objects, as CellB on Node and wrangler read them
web/                    the page: index.html, main.tsx, styles.css, cellb-host.ts
scripts/build.ts        workerd/ and web/build/ (with PeerShare's session origins)
scripts/machines.ts     machines on one HTTPeers mesh, each a Node host running the application
scripts/run.ts          `browser`: its layout, then two tabs on a mesh; `node`: two Node hosts; `serve`; `screenshots`
scripts/file-sync.ts    the two peers' scenario in Chromium on Node hosts
scripts/browser-mesh.ts the two peers' scenario on the browser host, through a relay
tests/                  the application on Node hosts; tests/screenshots/ its views
```

## Hosts

- **Node:** two peers share a folder and see each other's changes (`tests/file-sync.test.ts` through the commands, `node scripts/run.ts node` through the pages in Chromium, each page on its own Node host).
- **Browser:** the same, with each peer's runtime in its own tab (CellB in the tab's worker): `node scripts/run.ts browser`. The tab joins an HTTPeers mesh when its page names a mesh configuration beside the build (`?mesh=<file>.json`; system.peers' `./browser`): its worker runs a libp2p node over a relay, serves its Worker's edge to the mesh's members with their peers attested, and file-sync reaches peers through it. Without one, the Sync view says the device is on no mesh. How a person's tab gets its configuration (PeerShare's invite as the hub's) is a follow-up.
