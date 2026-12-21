# Template

The smallest application of the platform, to copy when you start a new one. It greets a name
typed in its Hello view, counts the greetings, and shows how an application, its fragments, its
hosts and its page fit together.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Application** `org.statewalker.app.template`, "Template", version 1.0.0.

**Fragments:** [`system.l10n`](../../fragments/system.l10n), [`system.workbench`](../../fragments/system.workbench), [`system.jobs`](../../fragments/system.jobs), [`org.statewalker.hello`](../../fragments/org.statewalker.hello).

**Opens on:** `org.statewalker.hello/show`, `system.jobs/show` (aside).

**Hosts:** `browser`, `node`, `workerd`.
<!-- provides:end -->

It runs the platform's `system.l10n` and `system.workbench`, and one fragment of its own,
[`org.statewalker.hello`](../../fragments/org.statewalker.hello): a view, commands for people,
agents and MCP, a setting (the greeting) and a server half that counts greetings in the
fragment's instance. Agents reach `greet` and `greetings` over MCP, not the view's `show`.

With [`system.jobs`](../../fragments/system.jobs), its Greet later runs as the member's job:
listed in their Jobs list, followed (its log, its progress, its result) in the job's view,
cancelled there, and the member notified when it ends.

Its page opens on the Hello view, with the member's Jobs list beside it. `node scripts/run.ts
screenshots` takes it on the browser host at deviceScaleFactor 2:
[at start](tests/screenshots/1-start.png), [in use](tests/screenshots/2-in-use.png) (a name
greeted, the count), [at phone width](tests/screenshots/3-phone.png), and the jobs:
[the Jobs list](tests/screenshots/4-jobs.png) with a greeting waiting,
[a job's view](tests/screenshots/5-job.png) (its progress, log and result, and the notification
that it is done), and both [at phone width](tests/screenshots/6-jobs-phone.png)
([the job](tests/screenshots/7-job-phone.png)), and [its brand in the dark theme](tests/screenshots/8-dark.png) (statewalker/statewalker-root#915: its logo, favicon, tokens and font, `branding` in `application.ts`, its files in `web/assets/`). The view is the runtime's view object, drawn from
A2UI; its tab's title and icon come from its view type (`viewType({ title, icon })` in
`org.statewalker.hello`), which the hub sends with its surface, so a fragment of A2UI views needs
no client half on the page (statewalker/statewalker-root#1007).

## Requires

- Node 24 and pnpm (through corepack: `corepack enable`).
- The workspace packages it imports, built first: `pnpm --filter "@statewalker/template.app^..." run build`.
- Per host of the scenario: workerd and wrangler come with its dependencies (`workerd`,
  `cloudflare`: `wrangler dev` in local mode, nothing deployed); `bun` needs Bun on the `PATH`
  (or `BUN=/path`); `browser` and `screenshots` need Chromium, the machine's Chrome or
  Playwright's (`pnpm exec playwright-core install chromium`; `CHROME=/path` picks another).

## Use

```sh
pnpm --filter "@statewalker/template.app^..." run build   # the packages it uses, from the root
cd apps/template
pnpm build            # workerd/ and web/build/
pnpm serve            # the app runtime in this process (node); `pnpm serve browser`: CellB in the tab
pnpm test             # the application on the in-process host
pnpm node             # its part of the cross-host scenario on a host: node, workerd, cloudflare, cellb, bun, browser
pnpm screenshots      # its views into tests/screenshots/
```

`pnpm serve node` keeps its objects in `data/serve-node`, so a restart keeps them; `pnpm serve
browser` serves only the files, and the tab runs the app runtime itself (`?host=browser`). Each
host has a script of its own: `pnpm node`, `pnpm workerd`, `pnpm cloudflare`, `pnpm cellb`,
`pnpm bun`, `pnpm browser`.

## Test

- `tests/hello.test.ts`: greet answers with the greeting setting and counts, a refused name says
  why, and the count survives the runtime's sleep; the Hello view greets the name typed in it and
  shows the count; agents reach `greet` and `greetings` over MCP, not the view's `show`.
- `tests/brand.test.ts`: `describe` gives the page the template's full brand, every file it
  names is in `web/assets/`, and its MCP server is named after the application, not the platform.
- `tests/scenario.test.ts`: its part of the cross-host scenario, in process.
- `tests/build.test.ts`: the build makes the Worker for each host and the page, with its assets;
  each fragment's Cloudflare Worker carries the checkers its own schemas need and no other
  (`@cfworker/json-schema` for `s.*`, Valibot for Valibot: no host or cell installs a validator,
  statewalker/statewalker-root#1031).
- `tests/standard-schema/`: a test application whose fragments write their commands and stored
  state in Valibot and `s.*` (statewalker/statewalker-root#1031): Valibot checks in its own words,
  a bad `put` stores nothing, and what was stored survives a sleep. Its vitest file runs it in
  process; `node tests/standard-schema/run.ts workerd|cloudflare` (the CI jobs
  `standard schema (workerd)` and `standard schema (cloudflare)`) on those hosts.

The `tests/` files run on Node in the `ci` job. `node scripts/run.ts <host>` (the CI jobs
`template (node)`, `template (workerd)`, `template (cellb)`, `template (bun)`,
`template (browser)` and `template (cloudflare)`) runs [scripts/scenario.ts](scripts/scenario.ts):
greet answers with the greeting setting and counts, a blank name is refused, the count survives
the host's sleep (a restart), the Hello view greets the name typed in it on a subscriber
connection, and a greeting later runs as a job, the hello fragment's Workflow, which a restart of
the host while it waits does not stop and which greets once (statewalker/statewalker-root#879;
under `wrangler dev`, whose Workflows engine does not resume an instance after a restart, without
the restart); system.jobs lists that job as the member's, its log and progress read and caught
up from a stamp, a job that waits is cancelled at once, and a job that ends notifies its starter
on her own page (statewalker/statewalker-root#880). In the browser it first checks that its page
opens on the Hello view, with the Jobs list beside it.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Applications**, layer 8 of 8: configurations of fragments, each with its hosts, its page and its tests.

- Builds on: [`core.app-runtime`](../../packages/core.app-runtime), [`core.host.browser`](../../packages/core.host.browser), [`core.host.node`](../../packages/core.host.node), [`core.host.workerd`](../../packages/core.host.workerd), [`core.kernel`](../../packages/core.kernel), [`core.workbench.view-shadcn`](../../packages-react/core.workbench.view-shadcn), [`devkit.app-shell.node`](../../packages/devkit.app-shell.node), [`org.statewalker.hello`](../../fragments/org.statewalker.hello), [`system.jobs`](../../fragments/system.jobs), [`system.l10n`](../../fragments/system.l10n), [`system.workbench`](../../fragments/system.workbench).
- Used by: nothing.
<!-- layer:end -->

## Start an application in five steps

1. **Copy this folder** to `apps/<name>/` and rename it everywhere it says `template`: the package
   in `package.json` (`@statewalker/<name>.app`), the hosts' name in `scripts/build.ts` (its
   Workers' and Durable Objects' names), `wrangler.jsonc`'s `name`, the runtime its scenario
   creates (`scripts/scenario.ts`) and the browser host's name (`web/cellb-host.ts`, step 4).
   `pnpm install` from the repository root links it.
2. **Name and brand it** in `application.ts`: its `id`, `title`, `branding` (its title and
   accent; a logo, a favicon, shadcn tokens for light and dark and fonts if it has them, their
   files in `web/assets/`), its initial
   `layout` (the views its page opens and their dock areas), the fragments it
   runs (`fragments`) and application-level setting defaults (`settings`).
3. **Write its fragments** as packages in the repository's `fragments/`, as
   [`org.statewalker.hello`](../../fragments/org.statewalker.hello) is: `src/api.ts` (`ID` and
   every key built from it), `src/index.ts` (`defineFragment`), one file per role (views,
   commands, server), a client half (`src/client.ts`, `client` in `defineFragment`, a
   `./client` export; statewalker-platform#342) only where a view needs React components or a
   tab its view type cannot name (hello has none: its view type names its tab), its README in the platform's module
   template ([docs/module-readme.md](../../docs/module-readme.md)), `tests/` (its commands on a test application of its own, `tests/app.test.ts`). Add
   each to `web/styles.css`'s `@source` list. The repository's
   architecture test checks the layout and the keys. List each in `catalog.ts`, with its
   language sidecars, and in the application's `fragments`.
4. **Show it** in `web/main.tsx`: `startPage` from `@statewalker/core.workbench.view-shadcn`
   connects to the app runtime (creating it when new: `onCreate`), draws every surface it sends,
   shows the application's brand in its header, opens the views of the application's `layout`
   (here: the Hello view; statewalker-platform#340). `web/styles.css`
   imports the platform's page styles (`@statewalker/core.workbench.view-shadcn/styles.css`) and
   names the fragments whose classes it uses; `web/cellb-host.ts` runs the Worker in the tab for the `browser` host,
   one call to `@statewalker/core.host.browser/worker`'s `serveBrowserHost({ name })` (rename the
   name with the app, or two apps on one origin share their objects).
5. **Build, serve and test it**: `pnpm run build` (`scripts/build.ts`, on
   `@statewalker/devkit.app-shell.node`); `pnpm serve [node|cellb|browser] [port]` and
   `node scripts/run.ts <host>` (`scripts/run.ts`, on `@statewalker/devkit.app-shell.node/hosts`:
   its part of the cross-host scenario, `scripts/scenario.ts`, on node, workerd, cloudflare,
   cellb, bun or browser; give the application's entries to the CI's `apps` matrix); and
   `tests/hello.test.ts`, which runs the application in an app runtime of the in-process host
   (`@statewalker/core.host.node`); `node scripts/run.ts screenshots`, its views into
   `tests/screenshots/`. Its README follows [docs/module-readme.md](../../docs/module-readme.md):
   `pnpm run docs` at the root fills its generated parts.

## Layout

```
application.ts          the application definition
catalog.ts              what its hosts can run: the application, its fragments, their sidecars
src/hosts/entry-*.ts    the Worker per host: workerd (and Cloudflare), CellB on Node, CellB in a tab
wrangler.jsonc          the Worker's Durable Objects, as CellB on Node and wrangler read them
web/                    the page: index.html, main.tsx, styles.css, cellb-host.ts
scripts/build.ts        workerd/ and web/build/; the application as devkit's hosts run it
scripts/run.ts          `<host>`: its part of the scenario; `serve [node|cellb|browser] [port]`: its page
scripts/scenario.ts     what every host must do for it
tests/                  the application on the in-process host
```
