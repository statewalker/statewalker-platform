# PeerShare

sandclaw's PeerShare on the platform (statewalker/statewalker-platform#326,
statewalker/statewalker-root#762 step 6): a member shares local HTTP services with Guests they
invite, over an HTTPeers mesh whose hub is the member's page; a Guest opens each shared Service in
an isolated session origin of its own. The files and the explorer stay beside it, as in every
application; the rest is the fragment
[`org.statewalker.peershare`](../../fragments/org.statewalker.peershare). Moved out of
`apps/platform-model` into a folder of its own by statewalker-platform#338: like every application
it is a configuration of fragments, its hosts and its tests.

```sh
pnpm --filter "@statewalker/peershare.app^..." run build   # the packages it uses, from the root
cd apps/peershare
pnpm serve            # its page, the app runtime in this process; `pnpm serve browser`: CellB in the tab
pnpm browser          # its scenario in Chromium (CHROME=/path picks the browser)
pnpm test
```

## Layout

```
application.ts          peershareApp: its fragments, brand and setting defaults
catalog.ts              what its hosts can run: the application, its fragments, their sidecars
src/hosts/entry-*.ts    the Worker per host: workerd (and Cloudflare), CellB on Node, CellB in a tab
wrangler.jsonc          the Worker's Durable Objects, as CellB on Node and wrangler read them
web/                    the page: index.html, main.tsx, styles.css, cellb-host.ts
scripts/build.ts        workerd/ and web/build/; the application as devkit's hosts run it, with its
                        session origins (`ps-<name>.localhost`, the fragment's session shell)
scripts/run.ts          `browser`: its scenario; `serve [node|cellb|browser] [port]`: its page
scripts/peershare.ts    its scenario in Chromium
tests/                  the application on the in-process host
```

## What the tests show

`node scripts/run.ts browser` ([scripts/peershare.ts](scripts/peershare.ts), the CI job
`peershare (browser)`): Dirk and Claudia, two browser contexts with a runtime each on this
process's server, a relay, Dirk's local proxy and an app with a WebSocket. Dirk shares the app
from his Sharer view and invites Claudia; her Guest view joins, and the app shows in a session
origin of its own (`ps-<name>.localhost`, the session shell served by the page server's `hosts`),
its WebSocket over the mesh; Dirk revokes her and she is told. Screenshots go to
`data/peershare-*.png`.

- `tests/peershare.test.ts`: a Sharer's name and Services kept across a sleep; a target a kind
  cannot share refused with the reason; no command is an agent's tool; the Sharer and Guest views
  give the page what it needs; each member has their own Sharer; its language sidecar holds every
  text it shows.
- `tests/build.test.ts`: the build makes the Worker for each host and the page.
