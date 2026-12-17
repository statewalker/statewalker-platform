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
scripts/run.ts          `browser`: its scenario; `serve [node|cellb|browser] [port]`: its page
scripts/sandbox.ts      its scenario in Chromium
tests/                  the application on the in-process host
```

## What the tests show

`node scripts/run.ts browser` ([scripts/sandbox.ts](scripts/sandbox.ts), apps/sandbox's
sandbox.e2e ported; the CI job `sandbox (browser)`): the page of a runtime on this process's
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
