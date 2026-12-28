# Sandbox

Run a script you do not trust in isolation: it runs in an iframe on a random origin, and reaches your notes,
files and the network only through what you grant it on the page, which is nothing by default.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Application** `org.statewalker.app.sandbox`, "Sandbox", version 1.0.0.

**Fragments:** [`system.files`](../../fragments/system.files), [`system.l10n`](../../fragments/system.l10n), [`system.workbench`](../../fragments/system.workbench), [`system.help`](../../fragments/system.help), [`org.statewalker.notes`](../../fragments/org.statewalker.notes), [`org.statewalker.sandbox`](../../fragments/org.statewalker.sandbox).

**Opens on:** `org.statewalker.sandbox/show`.

**Setting defaults:** `org.statewalker.notes/notes-folder` `"demo"`.

**Hosts:** `browser`.
<!-- provides:end -->

The sandbox fragment, [`org.statewalker.sandbox`](../../fragments/org.statewalker.sandbox), runs
the script in an iframe on a random origin, with a CellB runtime of its own. The script reaches
the system only through the fragment's broker, under the page's token narrowed to a grant: one
folder, selected commands, proxied network. The grant is shown on the page and is empty by
default. The notes fragment's commands are what a sandbox may be granted, and the files fragment
holds the folder it may be given. Only the owner sets the grant, and a system command can never be
granted.

Its page opens on the sandbox view, its frame open. `node scripts/run.ts screenshots` takes its
views on the browser host at deviceScaleFactor 2: [at start](tests/screenshots/1-start.png)
(nothing granted), [in use](tests/screenshots/2-in-use.png) (List Notes granted, the script's
answer listing a note) and [at phone width](tests/screenshots/3-phone.png). The sandbox view is
the runtime's view object, drawn by the fragment's client half with the shadcn kit: the grant panel
and the script, its frame's own origin shown.

## Requires

- Node 24 and pnpm (through corepack: `corepack enable`).
- The workspace packages it imports, built first: `pnpm --filter "@statewalker/sandbox.app^..." run build`.
- Chromium for `browser` and `screenshots`: the machine's Chrome if there is one, else
  Playwright's (`pnpm exec playwright-core install chromium`); `CHROME=/path` picks another.
- A browser that resolves `*.localhost` to the loopback: the frame's origin is `sbx-<hex>.localhost`.

## Use

```sh
pnpm --filter "@statewalker/sandbox.app^..." run build   # the packages it uses, from the root
cd apps/sandbox
pnpm build            # workerd/ and web/build/
pnpm serve            # its page, the app runtime in this process
pnpm test             # the application on the in-process host
pnpm browser          # its layout, then its scenario in Chromium
pnpm screenshots      # its views into tests/screenshots/
```

`pnpm serve [node|cellb|browser] [port]` serves its page for a person, on port 8080 unless given.

## Test

- `tests/sandbox.test.ts`: the grant is empty by default and offers only agents' commands, never
  a system one; set-grant refuses what is not offered; only the owner sets the grant; the narrowed
  token runs the granted commands only, and the files only with a folder; a revoked narrowed token
  is refused; an encoded dot segment stays a name inside the folder.
- `tests/build.test.ts`: the build makes the Worker for each host and the page.
- `node scripts/run.ts browser` (the CI job `sandbox (browser)`) first opens its page on the
  browser host and checks its layout, with the frame open, then runs
  [scripts/sandbox.ts](scripts/sandbox.ts): the page of a runtime on this process's server, its
  sandbox view, the iframe on a random origin (`sbx-<hex>.localhost`) with a CellB runtime of its
  own, the grant panel empty by default. With nothing granted, notes, files and fetch are refused,
  XHR is blocked by the CSP and the page is out of reach. Granted List Notes, a folder and the
  page's origin, those pass while the rest is still refused. A system command cannot be granted.

The `tests/` files run on Node in the `ci` job. Its fragment is also tested through its commands
on a test application of its own (`fragments/org.statewalker.sandbox/tests/app.test.ts`).

## Layer

<!-- layer:begin (pnpm run docs) -->
**Applications**, layer 7 of 7: configurations of fragments, each with its hosts, its page and its tests.

- Builds on: [`core.host.browser`](../../packages/core.host.browser), [`core.host.node`](../../packages/core.host.node), [`core.host.workerd`](../../packages/core.host.workerd), [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`devkit.app.node`](../../packages/devkit.app.node), [`org.statewalker.notes`](../../fragments/org.statewalker.notes), [`org.statewalker.sandbox`](../../fragments/org.statewalker.sandbox), [`system.files`](../../fragments/system.files), [`system.help`](../../fragments/system.help), [`system.l10n`](../../fragments/system.l10n), [`system.workbench`](../../fragments/system.workbench).
- Used by: nothing.
<!-- layer:end -->

## Layout

```
application.ts          sandboxApp: its fragments, brand, setting defaults and initial layout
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
