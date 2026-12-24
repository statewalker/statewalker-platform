# PeerShare

Share HTTP services running on your machine with people you invite. The member's page is the hub
of an HTTPeers mesh; a Guest who accepts the invitation opens each shared Service in an isolated
session origin of its own, and the member can revoke a Guest at any time.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Application** `org.statewalker.app.peershare`, "PeerShare", version 1.0.0.

**Fragments:** [`system.files`](../../fragments/system.files), [`system.l10n`](../../fragments/system.l10n), [`system.workbench`](../../fragments/system.workbench), [`system.help`](../../fragments/system.help), [`system.explorer`](../../fragments/system.explorer), [`org.statewalker.peershare`](../../fragments/org.statewalker.peershare).

**Opens on:** `system.explorer/show-explorer`, `org.statewalker.peershare/show`.

**Hosts:** `browser`.
<!-- provides:end -->

The files and the explorer stay beside it, as in every application; the rest is the fragment
[`org.statewalker.peershare`](../../fragments/org.statewalker.peershare): the Sharer view (a
member's name, Services and invitations) and the Guest view. No command is an agent's tool, and
each member has their own Sharer.

Its page opens on the explorer and the Sharer. `node scripts/run.ts screenshots` takes its views
on the browser host at deviceScaleFactor 2: [at start](tests/screenshots/1-start.png),
[in use](tests/screenshots/2-in-use.png) (a name, two Services, not reachable here) and
[at phone width](tests/screenshots/3-phone.png). The Sharer and Guest views are the runtime's
view objects. The fragment's client half draws them from their data models with the shadcn kit,
because the mesh runs in the page; the explorer is A2UI. On a phone the layout's first view, the
Files, is in front. One known limit: the Services'
action rows wrap unevenly.

## Requires

- Node 24 and pnpm (through corepack: `corepack enable`).
- The workspace packages it imports, built first: `pnpm --filter "@statewalker/peershare.app^..." run build`.
- Chromium for `browser` and `screenshots`: the machine's Chrome if there is one, else
  Playwright's (`pnpm exec playwright-core install chromium`); `CHROME=/path` picks another.
- A browser that resolves `*.localhost` to the loopback: each Service opens on its own session
  origin, `ps-<name>.localhost`.

## Use

```sh
pnpm --filter "@statewalker/peershare.app^..." run build   # the packages it uses, from the root
cd apps/peershare
pnpm build            # workerd/ and web/build/, with its session origins
pnpm serve            # its page, the app runtime in this process; `pnpm serve browser`: CellB in the tab
pnpm test             # the application on the in-process host
pnpm browser          # its layout, then its scenario in Chromium
pnpm screenshots      # its views into tests/screenshots/
```

`pnpm serve [node|cellb|browser] [port]` serves its page for a person, on port 8080 unless given.

## Test

- `tests/peershare.test.ts`: a Sharer's name and Services kept across a sleep; a target a kind
  cannot share refused with the reason; no command is an agent's tool; the Sharer and Guest views
  give the page what it needs; each member has their own Sharer; its language sidecar holds every
  text it shows.
- `tests/build.test.ts`: the build makes the Worker for each host and the page.
- `node scripts/run.ts browser` (the CI job `peershare (browser)`) first opens its page on the
  browser host and checks its layout, then runs [scripts/peershare.ts](scripts/peershare.ts):
  Dirk and Claudia, two browser contexts with a runtime each on this process's server, a relay,
  Dirk's local proxy and an app with a WebSocket. Dirk shares the app from his Sharer view and
  invites Claudia; her Guest view shows the invite, says so while Dirk is away, and joins once he
  is back, and the app shows in a session origin of its own
  (`ps-<name>.localhost`, the session shell served by the page server's `hosts`), its WebSocket
  over the mesh; she is told when he pauses it, when it is down and when he is away; Dirk revokes her and she is told. Screenshots go to `data/peershare-*.png`.

The `tests/` files run on Node in the `ci` job. Its fragment is also tested through its commands
on a test application of its own (`fragments/org.statewalker.peershare/tests/app.test.ts`).

## Layer

<!-- layer:begin (pnpm run docs) -->
**Applications**, layer 7 of 7: configurations of fragments, each with its hosts, its page and its tests.

- Builds on: [`core.host`](../../packages/core.host), [`core.host.browser`](../../packages/core.host.browser), [`core.host.node`](../../packages/core.host.node), [`core.host.workerd`](../../packages/core.host.workerd), [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`devkit.app.node`](../../packages/devkit.app.node), [`org.statewalker.peershare`](../../fragments/org.statewalker.peershare), [`system.explorer`](../../fragments/system.explorer), [`system.files`](../../fragments/system.files), [`system.help`](../../fragments/system.help), [`system.l10n`](../../fragments/system.l10n), [`system.workbench`](../../fragments/system.workbench).
- Used by: nothing.
<!-- layer:end -->

## Layout

```
application.ts          peershareApp: its fragments, brand, setting defaults and initial layout
catalog.ts              what its hosts can run: the application, its fragments, their sidecars
src/hosts/entry-*.ts    the Worker per host: workerd (and Cloudflare), CellB on Node, CellB in a tab
wrangler.jsonc          the Worker's Durable Objects, as CellB on Node and wrangler read them
web/                    the page: index.html, main.tsx, styles.css, cellb-host.ts
scripts/build.ts        workerd/ and web/build/; the application as devkit's hosts run it, with its
                        session origins (`ps-<name>.localhost`, the fragment's session shell)
scripts/run.ts          `browser`: its layout, then its scenario; `serve [node|cellb|browser] [port]`: its
                        page; `screenshots`: its views
scripts/peershare.ts    its scenario in Chromium
tests/                  the application on the in-process host; tests/screenshots/ its views
```
