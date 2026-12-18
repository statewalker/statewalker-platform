# File sync

Peers share folders and keep them in sync (statewalker/statewalker-root#861; the projects ADR's decisions 1 and 15, step 6), as a configuration of fragments: the files, the explorer, [`system.peers`](../../fragments/system.peers) (which peers may reach the runtime), [`org.statewalker.git`](../../fragments/org.statewalker.git) (the history and its view), [`org.statewalker.peershare`](../../fragments/org.statewalker.peershare) and [`org.statewalker.file-sync`](../../fragments/org.statewalker.file-sync), which shares a folder with one peer of an HTTPeers mesh and keeps both sides even with git (commit, pull with a merge, push; a line both changed is a conflict left for a person).

- **A shared folder** is a project: a folder with `.project/manifest.json` (or one the runtime configuration declares) in any mount; the mount is only where its storage attaches.
- **Who may sync what:** only the owner shares; a share's link holds a grant narrowed to that peer and to pulling (or pulling and pushing), and answers only for that share; path rules hold on the sharer's side; agents get only the list.

```sh
pnpm --filter "@statewalker/file-sync.app^..." run build   # the packages it uses, from the root
cd apps/file-sync
pnpm serve            # its page, the app runtime in this process; `pnpm serve browser`: CellB in the tab
pnpm node             # two peers' pages in Chromium, each on its own Node host (CHROME=/path picks the browser)
pnpm browser          # its layout on the browser host
pnpm test
```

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

Its page opens on its own views (`layout` in `application.ts`): the explorer and the Sync view.

## Its views

`node scripts/run.ts screenshots` takes them at deviceScaleFactor 2: on the browser host [at start](tests/screenshots/1-start.png) (the tab's host is on no mesh) and [at phone width](tests/screenshots/4-phone.png); in use on the Node hosts, [Alice's view after sharing](tests/screenshots/2-alice-shared.png) (the link shown once) and [Bob's after a join and two syncs](tests/screenshots/3-bob-synced.png) (Alice's and his files in his explorer, "In sync."). The Sync view is A2UI drawn by the platform's renderer with the shadcn kit; the explorer is A2UI. Gaps: the link runs past the view's edge (#370); Mode is a text field, not a choice, and there is no Copy button nor translation yet (#371).

## Hosts

- **Node:** two peers share a folder and see each other's changes (`tests/file-sync.test.ts` through the commands, `node scripts/run.ts node` through the pages in Chromium, each page on its own Node host).
- **Browser:** the same, with each peer's runtime in its own tab (CellB in the tab's worker): `node scripts/run.ts browser`. The tab joins an HTTPeers mesh when its page names a mesh configuration beside the build (`?mesh=<file>.json`; system.peers' `./browser`, statewalker-platform#369): its worker runs a libp2p node over a relay, serves its Worker's edge to the mesh's members with their peers attested, and file-sync reaches peers through it. Without one, the Sync view says the device is on no mesh. How a person's tab gets its configuration (PeerShare's invite as the hub's) is a follow-up.

## What the tests show

- `node scripts/run.ts node` (the CI job `file-sync (node)`), [scripts/file-sync.ts](scripts/file-sync.ts): Alice's and Bob's machines, each a Node host serving the page on its own port, on one HTTPeers mesh. Alice shares a folder from her Sync view (the link shows there); Bob pastes it into his and joins, and Alice's files show in his explorer; his new file reaches hers after his Sync, and hers reaches him after his next.
- `node scripts/run.ts browser` (the CI job `file-sync (browser)`): its page on the browser host opens on the explorer and the Sync view, on no mesh; then [scripts/browser-mesh.ts](scripts/browser-mesh.ts): a circuit relay on the loopback, the runner as the mesh's hub (a key and a membership per tab, in `mesh-<user>.json` beside the build), two browser contexts each with its runtime in its tab. Alice shares a folder from her Sync view, Bob joins it across the relay, and each one's change reaches the other, seen in their explorer.
- `tests/file-sync.test.ts`: its layout; two peers share a folder through the commands: Bob joins, his changes (a new folder too) reach Alice's folder, hers reach his, his commit is in her git log, and once she ends the share his sync is refused and nothing reaches her.
- `tests/build.test.ts`: the build makes the Worker for each host and the page.

Its fragment is also tested through its commands on a test application of its own (`fragments/org.statewalker.file-sync/tests/`): conflicts, read shares, another peer with a stolen link, an ended share, the owner-only share, the agents' tools, the Sync view per member.
