# Sandbox

statewalker-platform's old `apps/sandbox` rebuilt on the platform (statewalker/statewalker-root#848,
part of #763): untrusted code runs in an iframe on a random origin, in a CellB runtime of its own,
and reaches the system only through the broker of
[`org.statewalker.sandbox`](../../fragments/org.statewalker.sandbox), under the page's token
narrowed to a grant (one folder, selected commands, proxied network) that is shown on the page and
empty by default. The notes fragment's commands are what a sandbox may be granted (the old app's
notebook), and the files fragment holds the folder it may be given. Moved out of
`apps/platform-model` into a folder of its own by statewalker-platform#338: like every application
it is a configuration of fragments, its hosts and its tests.

```sh
pnpm --filter "@statewalker/sandbox.app^..." run build   # the packages it uses, from the root
cd apps/sandbox
pnpm serve            # its page, the app runtime in this process
pnpm browser          # its scenario in Chromium (CHROME=/path picks the browser)
pnpm test
```

## Layout

```
application.ts          sandboxApp: its fragments, brand and setting defaults
catalog.ts              what its hosts can run: the application, its fragments, their sidecars
src/hosts/entry-*.ts    the Worker per host: workerd (and Cloudflare), CellB on Node, CellB in a tab
wrangler.jsonc          the Worker's Durable Objects, as CellB on Node and wrangler read them
web/                    the page: index.html, main.tsx, styles.css, cellb-host.ts
scripts/build.ts        workerd/ and web/build/; the application as devkit's hosts run it
scripts/run.ts          `browser`: its layout, then its scenario; `serve [node|cellb|browser] [port]`: its
                        page; `screenshots`: its views
scripts/sandbox.ts      its scenario in Chromium
tests/                  the application on the in-process host; tests/screenshots/ its views
```

Its page opens on its own view (`layout` in `application.ts`, statewalker-platform#340): the
sandbox, its frame open.

## Its views

`node scripts/run.ts screenshots` takes them on the browser host at deviceScaleFactor 2:
[at start](tests/screenshots/1-start.png) (nothing granted), [in use](tests/screenshots/2-in-use.png)
(List Notes granted, the script's answer listing a note) and [at phone width](tests/screenshots/3-phone.png). The sandbox view is the
runtime's view object, drawn by the fragment's client half with the shadcn kit: the grant panel and
the script, its frame's own origin shown. No gap was found.

## What the tests show

`node scripts/run.ts browser` (the CI job `sandbox (browser)`) first opens its page on the browser
host and checks its layout, with the frame open, then runs [scripts/sandbox.ts](scripts/sandbox.ts)
(apps/sandbox's sandbox.e2e ported): the page of a runtime on this process's
server, its sandbox view, the iframe on a random origin (`sbx-<hex>.localhost`) with a CellB
runtime of its own, the grant panel empty by default; with nothing granted, notes, files and fetch
are refused, XHR is blocked by the CSP and the page is out of reach; granted List Notes, a folder
and the page's origin, those pass while the rest is still refused; a system command cannot be
granted.

- `tests/sandbox.test.ts`: the grant is empty by default and offers only agents' commands, never
  a system one; set-grant refuses what is not offered; only the owner sets the grant; the narrowed
  token runs the granted commands only, and the files only with a folder; a revoked narrowed token
  is refused; an encoded dot segment stays a name inside the folder.
- `tests/build.test.ts`: the build makes the Worker for each host and the page.

Its fragment is also tested through its commands on a test application of its own
(`fragments/org.statewalker.sandbox/tests/app.test.ts`).
