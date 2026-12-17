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
scripts/run.ts          `browser`: its layout, then its scenario; `serve [node|cellb|browser] [port]`: its
                        page; `screenshots`: its views
scripts/peershare.ts    its scenario in Chromium
tests/                  the application on the in-process host; tests/screenshots/ its views
```

Its page opens on its own views (`layout` in `application.ts`, statewalker-platform#340): the
explorer and the Sharer.

## Its views

`node scripts/run.ts screenshots` takes them on the browser host at deviceScaleFactor 2:
[at start](tests/screenshots/1-start.png), [in use](tests/screenshots/2-in-use.png) (a name, two
Services, not reachable here) and [at phone width](tests/screenshots/3-phone.png). The Sharer and
Guest views are the runtime's view objects. The fragment's client half draws them from their data
models with the shadcn kit, because the mesh runs in the page; the explorer is A2UI. One gap is filed
as statewalker/statewalker-platform#349: the Services' action rows wrap unevenly. On a phone the
layout's first view, the Files, is in front (#342).

## What the tests show

`node scripts/run.ts browser` (the CI job `peershare (browser)`) first opens its page on the browser
host and checks its layout, then runs [scripts/peershare.ts](scripts/peershare.ts): Dirk and Claudia, two browser contexts with a runtime each on this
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

Its fragment is also tested through its commands on a test application of its own
(`fragments/org.statewalker.peershare/tests/app.test.ts`).
