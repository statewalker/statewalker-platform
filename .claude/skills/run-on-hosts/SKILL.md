---
name: run-on-hosts
description: Run a StateWalker platform application or fragment on every host (Node, workerd, CellB on Node and Bun, CellB in the browser, Cloudflare under wrangler) and take its screenshots. Use when checking that an app or fragment works on a host, serving its page, or capturing its views.
---

# Run on the hosts

The platform is **isomorphic**: one application's Worker runs on every **host**, and the same scenario must pass on each. The hosts (`@statewalker/devkit.app-shell.node/hosts`, `HOSTS`):

| Host | What runs |
|---|---|
| `node` | the app runtime in this process (`core.host.node`, `node:sqlite`) |
| `workerd` | the Worker under `workerd serve`, Durable Objects on disk |
| `cellb` / `bun` | CellB, the Worker in Node / in Bun |
| `browser` | CellB in a headless Chromium's tab, every call through the page |
| `cloudflare` | the cloud configuration: one Worker per fragment with a server part, under `wrangler dev` in local mode |

An application runs its part of the cross-host scenario (`scripts/scenario.ts`) through `scripts/run.ts`; a fragment whose server part uses something a host may lack (SQLite tables, WebAssembly, a parser) also has host tests of its own (section "A fragment's own host tests"). The guide's page is `docs/guide/09-testing-and-demos.md`; the rules for fragments, `docs/guide/10-for-agents.md`.

## Steps

1. **Build what it uses**, from the root: `pnpm --filter "@statewalker/<name>.app^..." run build`. Done when it exits 0. Rebuild after changing a fragment or the kernel: the hosts bundle the packages' `dist/`, and a stale kernel `dist/` makes every token `any` in the fragments built on it.

2. **Run its scenario on each host**, in `apps/<name>`:

   ```sh
   node scripts/run.ts node
   node scripts/run.ts workerd
   node scripts/run.ts browser
   node scripts/run.ts cellb        # and bun, cloudflare
   ```

   Each prints the scenario's steps and ends `OK: every step passed`. The browser run first checks that the page opens on the view of the application's `layout` (in `scripts/run.ts`: its tab named by the client half, one of its buttons): when a fragment's view is the layout, name its tab and button there. `(no S3 … the S3 step is skipped)` without a local S3, and in the browser run Rolldown's boxed warning about directives, are expected. Done when every host the application lists in CI ends `OK`.

3. **Screenshots.** `node scripts/run.ts screenshots` takes `pageScreenshots(app, shots)` on the browser host at deviceScaleFactor 2 into `tests/screenshots/<name>.png`; each shot is `{ name, act: (page) => …, viewport? }` with Playwright's `page`, and starts in a fresh browser context on an empty runtime, so a shot makes the data it shows itself. An A2UI field is found by its label (`page.getByRole("textbox", { name: "URL" })`), a button by its exact name (`getByRole("button", { name: "Add", exact: true })`); wait on a text that appears once on the page (a locator matching two elements times out). The shots: one at start, one in use (typed and clicked through the view), one at phone width (`{ width: 390, height: 800 }`). At phone width the page is a stack of tabs: a view the layout opens second is behind its tab, so the shot clicks the tab first (`page.getByText("Jobs", { exact: true }).first().click()`). Done when the files are written and you have looked at each one: the view's labels, data and buttons show, nothing is cut off. A view of a React client half drawn without its layout (a table cut off at phone width instead of stacking, a plain button) usually means the application's `web/styles.css` does not scan that fragment's `src/` and `client/` (`compose-app`, step 4): Tailwind drops their classes without a warning.

4. **Serve it for a person.** `node scripts/run.ts serve node 8080` (the runtime in this process, kept in `data/serve-node`) or `serve browser` (only the files; the tab runs the runtime). Open `http://127.0.0.1:8080/`.

## Chromium

The browser host and screenshots launch `$CHROME` when set, else Chrome, else Playwright's own Chromium (`launchChromium` in `packages/devkit.app-shell.node/src/hosts/run.ts`). Where none launches, set `CHROME` to a Chromium binary.

## A fragment's own host tests

Models (statewalker-platform#344): `fragments/org.statewalker.search/tests/workerd.test.ts` and `browser.test.ts`, with `tests/hosts/entry-workerd.ts` and `entry-browser.ts`.

- **workerd**: `tests/hosts/entry-workerd.ts` is the fragment's test application on `runtimeWorker(newCatalog([app], fragments))` (`@statewalker/core.host.workerd/worker`); the test bundles it with Rolldown (`platform: "browser"`, conditions `source, browser, import, module, default`), writes a `config.capnp`, starts `workerd serve`, signs in at `/auth/dev-login` and runs commands at `/runtimes/<user>/<name>/api/run`.
- **browser**: `tests/hosts/entry-browser.ts` runs the fragment's server part in a `FragmentCell` (`@statewalker/core.app-runtime`) over sqlite-wasm, as CellB's browser host keeps an instance, and leaves its answer on `globalThis`; the test bundles it, opens it in Chromium (`playwright-core`) and checks the answer.

The fragment then has `workerd`, `rolldown`, `playwright-core`, `@statewalker/core.host.workerd`, `@statewalker/core.app-runtime/access`, `@statewalker/webrun-biscuit` and `@sqlite.org/sqlite-wasm` as `devDependencies`, as search has them. Done when both tests pass with `pnpm --filter @statewalker/fragment.<name> test`.

## A fragment's test application on every host

When the scenario needs the whole platform (jobs, Workflows, the change stream, several users), run the fragment's own test application through `runOnHost` on all six hosts, as an application of apps/ runs. The models are `fragments/org.statewalker.wiki/tests/hosts/` (all six hosts) and `fragments/org.statewalker.fsm-process/tests/conformance/` (five).

1. **Its application, host-free.** Put it in `tests/app-catalog.ts` (the `Application` and its fragments; a fragment split into `.` and `./server` paired with `withServer`, as `compose-app` step 3 shows). `tests/hosts/catalog.ts` makes it a `newCatalog`. `tests/app.ts` runs it on `localHost` for the vitest tests.
2. **Its build and hosts.** In `tests/hosts/`, write the same files an application has: `build.ts` (`appBuilder` with `root` this folder and `fragmentFolder(id)` = `../../../<id>/src`; it exports the `HostApp`), `src/hosts/entry-workerd.ts`, `entry-node.ts` and `entry-browser.ts` (export `workflows` from `runtimeWorker` when a fragment declares Workflows), `web/` (`cellb-host.ts`, `index.html`, `main.tsx`, `styles.css`), `wrangler.jsonc`, and a `.gitignore` listing `data/`, `workerd/`, `web/build/` and `cloudflare/`.
3. **Its scenario.** `tests/hosts/scenario.ts` takes `HostRun`'s `api`, `restart` and, optionally, `edge`. `edge` is the only way to call as another user, and the browser host has none, so skip that step there. `tests/hosts/run.ts <host>` runs it through `runOnHost`. `tests/hosts.test.ts` runs it in process (`localHost`, `viaFetch`, `devLogin`).
4. **No TypeScript resolver.** `node tests/hosts/run.ts` strips types but does not map `./x.js` to `./x.ts`, and a fragment's `src/` imports `.js`. So everything run.ts loads imports with `.ts` extensions (set `allowImportingTsExtensions` in the fragment's tsconfig), and imports the fragment itself by its package name (`@statewalker/fragment.<name>`, its `dist/`). Build the fragment before running: `pnpm --filter "@statewalker/fragment.<name>..." run build`.
5. **Dev dependencies.** Add `@statewalker/devkit.app-shell.node`, `core.host.workerd`, `core.host.browser`, `@sqlite.org/sqlite-wasm`, `playwright-core`, `workerd`, `tailwindcss`, `@tailwindcss/cli` and `wrangler`. The Cloudflare host looks for `node_modules/.bin/wrangler` from the application's folder upward.
6. **CI.** Add one matrix row per host in `.github/workflows/ci.yml`, job `apps`, with `dir: fragments/<id>`, `package: "@statewalker/fragment.<name>"`, `self: true` (it builds the fragment too, for step 4) and `script: tests/hosts/run.ts`.

Done when `node tests/hosts/run.ts <host>` ends `OK: every step passed` on node, workerd, cellb, bun, browser and cloudflare.
