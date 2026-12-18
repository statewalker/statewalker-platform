# Template: start an application on the platform

The smallest application of the platform: an application definition with its brand, the
fragments it runs (the platform's `system.l10n` and `system.workbench`, and one of its own,
[`org.statewalker.hello`](../../fragments/org.statewalker.hello)), the Worker its hosts run, and
its page. The hello fragment has a view, commands for people, agents and MCP, a setting and a
server half that counts greetings in the fragment's instance.

```sh
pnpm --filter "@statewalker/template.app^..." run build   # the packages it uses, from the root
cd apps/template
pnpm serve            # the app runtime in this process (node); `pnpm serve browser`: CellB in the tab
pnpm node             # its part of the cross-host scenario on a host: node, workerd, cloudflare, cellb, bun, browser
pnpm test
```

## Start an application in five steps

1. **Copy this folder** to `apps/<name>/` and rename it everywhere it says `template`: the package
   in `package.json` (`@statewalker/<name>.app`), the hosts' name in `scripts/build.ts` (its
   Workers' and Durable Objects' names), `wrangler.jsonc`'s `name`, the runtime its scenario
   creates (`scripts/scenario.ts`) and the browser host's name (`web/cellb-host.ts`, step 4).
   `pnpm install` from the repository root links it.
2. **Name and brand it** in `application.ts`: its `id`, `title`, `branding`, its initial
   `layout` (the views its page opens and their dock areas), the fragments it
   runs (`fragments`) and application-level setting defaults (`settings`).
3. **Write its fragments** as packages in the repository's `fragments/`, as
   [`org.statewalker.hello`](../../fragments/org.statewalker.hello) is: `src/api.ts` (`ID` and
   every key built from it), `src/index.ts` (`defineFragment`), one file per role (views,
   commands, server), `src/client.ts`, its client half, naming its views' tabs (`client` in
   `defineFragment`, a `./client` export; statewalker-platform#342), its README in the platform's
   template, `tests/` (its commands on a test application of its own, `tests/app.test.ts`). Add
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
   `tests/screenshots/`.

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

## Its views

Its page opens on the view of its layout (`layout` in `application.ts`,
statewalker-platform#340): the Hello view, which `node scripts/run.ts browser` checks before the
scenario. `node scripts/run.ts screenshots` takes it on the browser host at deviceScaleFactor 2:
[at start](tests/screenshots/1-start.png), [in use](tests/screenshots/2-in-use.png) (a name
greeted, the count) and [at phone width](tests/screenshots/3-phone.png). The view is the runtime's
view object, drawn from A2UI; its tab's title and icon come from the fragment's client half
(`src/client.ts` of `org.statewalker.hello`), all a fragment of A2UI views needs on the page.

## What the tests show

`node scripts/run.ts <host>` (the CI jobs `template (<host>)`): greet answers with the greeting
setting and counts, a blank name is refused, the count survives the host's sleep (a restart), and
the Hello view greets the name typed in it on a subscriber connection; `tests/scenario.test.ts`
runs it in process.

`tests/build.test.ts`: the build makes the Worker for each host and the page. `tests/hello.test.ts`: greet answers with the greeting setting and counts, a refused name says
why, and the count survives the runtime's sleep; the Hello view greets the name typed in it and
shows the count; agents reach `greet` and `greetings` over MCP, not the view's `show`.

It replaced the old line's template (`app-shell.*`, `application.json`, a `fragment.jsonc`
fragment; statewalker/statewalker-root#763).
