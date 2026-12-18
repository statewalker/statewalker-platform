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
pnpm test
```

## Start an application in five steps

1. **Copy this folder** to `apps/<name>/` and rename the package in `package.json`
   (`@statewalker/<name>.app`). `pnpm install` from the repository root links it.
2. **Name and brand it** in `application.ts`: its `id`, `title`, `branding`, its initial
   `layout` (the views its page opens and their dock areas), the fragments it
   runs (`fragments`) and application-level setting defaults (`settings`).
3. **Write its fragments** as packages in the repository's `fragments/`, as
   [`org.statewalker.hello`](../../fragments/org.statewalker.hello) is: `src/api.ts` (`ID` and
   every key built from it), `src/index.ts` (`defineFragment`), one file per role (views,
   commands, server), its README in the platform's template, `tests/`. The repository's
   architecture test checks the layout and the keys. List each in `catalog.ts`, with its
   language sidecars, and in the application's `fragments`.
4. **Show it** in `web/main.tsx`: `startPage` from `@statewalker/core.workbench.view-shadcn`
   connects to the app runtime (creating it when new: `onCreate`), draws every surface it sends,
   opens the views of the application's `layout` (here: the Hello view; statewalker-platform#340)
   and runs `afterStart`. `web/styles.css` is the page's Tailwind
   and shadcn tokens; `web/cellb-host.ts` runs the Worker in the tab for the `browser` host,
   one call to `@statewalker/core.host.browser/worker`'s `serveBrowserHost({ name })` (rename the
   name with the app, or two apps on one origin share their objects).
5. **Build, serve and test it**: `pnpm run build` (`scripts/build.ts`, on
   `@statewalker/devkit.app-shell.node`), `pnpm serve [node|browser] [port]`
   (`scripts/serve.ts`), and `tests/hello.test.ts`, which runs the application in an app runtime
   of the in-process host (`@statewalker/core.host.node`).

## Layout

```
application.ts          the application definition
catalog.ts              what its hosts can run: the application, its fragments, their sidecars
src/hosts/entry-*.ts    the Worker per host: workerd (and Cloudflare), CellB on Node, CellB in a tab
wrangler.jsonc          the Worker's Durable Objects, as CellB on Node and wrangler read them
web/                    the page: index.html, main.tsx, styles.css, cellb-host.ts
scripts/build.ts        workerd/ and web/build/
scripts/serve.ts        the page for a person, on the node or browser host
tests/hello.test.ts     the application on the in-process host
```

## What the tests show

`tests/build.test.ts`: the build makes the Worker for each host and the page. `tests/hello.test.ts`: greet answers with the greeting setting and counts, a refused name says
why, and the count survives the runtime's sleep; the Hello view greets the name typed in it and
shows the count; agents reach `greet` and `greetings` over MCP, not the view's `show`.

It replaced the old line's template (`app-shell.*`, `application.json`, a `fragment.jsonc`
fragment; statewalker/statewalker-root#763).
