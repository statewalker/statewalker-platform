---
name: create-fragment
description: Create a new fragment of the StateWalker platform in fragments/: its package (entries . ./api ./server ./l10n), api.ts, server part and runtime half, l10n sidecar, README and test application, red then green. Use when adding a fragment or starting one from the template or org.statewalker.hello.
---

# Create a fragment

A **fragment** is one package in `fragments/<id>/`: its contract (`src/api.ts`), its runtime half (`src/index.ts`: commands, views, adapters, run in the app runtime), its server part (`src/server.ts`: its Durable Object, its state and Workflows), a translation sidecar (`src/l10n/`) and, only for React components, a client half. An application is a list of fragments (`compose-app`).

Read first: the rules and the decision table of the guide's page for agents, `docs/guide/10-for-agents.md`; the parts in `docs/guide/01-architecture.md`. The files to copy are `template/` beside this file (`org.statewalker.bookmarks`: three commands, two of them pure forwards, a declared error, a view with a list, a sidecar; it compiles and its tests pass). `fragments/org.statewalker.hello` is the same API with a setting and a Workflow (and, as every fragment whose views are all A2UI, no client half). The layout, `package.json` fields, README sections and import rules are checked by `tests/architecture.test.ts` and `tests/apps.test.ts`: run them, they say what is missing.

Run every command from the repository's root.

## Steps

1. **Name it.** Id `org.statewalker.<name>` (kebab-case `<name>`), folder `fragments/<id>`, package `@statewalker/fragment.<name>`. `system.*` ids are the platform's own. Done when `ls fragments` shows the id free.

2. **Copy the template.** its tracked files only (never `cp -r`: the template is a workspace package, so its untracked `node_modules/` holds links that break when moved, and its `dist/` holds the template's build): `mkdir fragments/<id> && git archive HEAD:.claude/skills/create-fragment/template | tar -x -C fragments/<id>`. Rename `bookmarks` in every file: `package.json` (`name`, `description`, one sentence starting "The fragment `<id>`:", `homepage`, `repository.directory`), `ID` in `src/api.ts`, the derived key `menus.view.<id>/show` in `src/l10n/*.json` and `tests/l10n.test.ts`, the tool names in `tests/app.test.ts`. Then `pnpm install` and `pnpm --filter "@statewalker/fragment.<name>^..." run build` (its dependencies' `dist/`: fragment tests resolve workspace packages there, so a stale or missing `dist/` fails or tests old code). Done when `grep -rni bookmark fragments/<id>` finds nothing you did not mean, and `pnpm --filter @statewalker/fragment.<name> test` runs the template's tests green.

3. **Write the contract** in `src/api.ts`. `ID = "<id>"` and `const { command, adapter, change, viewObject } = declare(ID)` (from `@statewalker/core.kernel/schema`): every key from a local key (`command("add", …)` is `<id>/add`), never `` `${ID}/…` `` by hand. One command token per command (`add-command`), each view's `viewObject` (`add-view`), the gateway's interface and its `adapter<Api>("<name>")` token (`add-adapter`), change tokens (`change<T>("<what>-changed")`), public constants. Schemas are the kernel's builders `s.*`; exported types are `Infer<typeof KernelSchema>` or `ResultOf<typeof Token>`, never a library's inferred type. Valibot is an option where its types or messages help: `declare(ID, { toJsonSchema: toStandardJsonSchema })` (from `@valibot/to-json-schema`), then `input: v.object({ … })`; the token publishes its JSON, and Valibot checks values in its own words (every check is the schema's own `~standard.validate`). A refinement or transform JSON Schema can't say is refused when the token is made. `api.ts` imports only `@statewalker/core.kernel` (`/schema`, and `import type` from the root), other fragments' `/api`, and a schema library only through `./schema` (`declare(ID, { toJsonSchema })`). Then cut the template's code to the new contract so the package still compiles. Done when `api.ts` names everything the fragment offers and `pnpm --filter @statewalker/fragment.<name> typecheck` passes.

4. **Red.** Rewrite the tests for your fragment: `tests/contract.test.ts` (the id is `api.ID`; every command under it; which ones `expose` agents; `contractProblems(api)` empty; tokens plain data; `declaredContributions` and the paired server part's methods), `tests/app.test.ts` (every command through `commandsOf(app, api)` on the fragment's own test application, as in [TESTING.md](TESTING.md); each refusal; each view on a `Subscriber`). Delete the template's assertions. Done when the tests fail for the right reason (`No command "<id>/…"`, a wrong value), never on an import or a typo.

5. **Green.** Write the two halves, as the template has them:
   - `src/server.ts`: `const methods = { … } satisfies ServerOf<Api, typeof state>` and `export const server = defineServer(methods, { state })` (`add-server-part`): its values in its declared `state` (`s.*` schemas, or synchronous Valibot ones), tables in `ctx.storage`, `emit(changed(Token, payload))` on every change, `return failed(code, data)` for a declared error.
   - `src/index.ts`: `export default defineFragment({ id: ID, title, requires, settings?, contributes: [...] })`, an array: the gateway `adapter(Token, forward(...names))`, one `command(Token, run | via(Adapter, "method"), { menu })` per command, each `viewType({...})`, settings. `requires` lists the tokens it uses (`L10n`, `Views`, …). No `version` (it comes from `package.json`), and no value import of `./server.js` (the host pairs the halves).
   - A client half only for React components (`add-view`, step 5).

   Done when every test of step 4 passes, unchanged.

6. **Languages.** The sidecar `<id>.l10n` is the package's `./l10n` entry, `src/l10n/` (already in the template's `package.json` and `tsdown.config.ts`): `index.ts` is `defineSidecar({ of: ID, locales: { de, fr, ru } })` and nothing else of the fragment imports it. `de.json`, `fr.json`, `ru.json` hold the same keys: every `ctx.t("<key>", …)` the fragment asks, plus the keys the chrome derives from its contributions (`menus.<menu>.<command id>`, `settings.<key>.title`, `settings.<key>.description`, `settingsGroups.<group id>.title`). First add each new key to `tests/l10n.test.ts`'s derived keys and see it red, then write the texts. Done when that test and `pnpm run test:repo` (its `l10n-complete` and `architecture` tests) pass. To see the texts in a runtime, list the sidecar (`import texts from "../src/l10n/index.js"`) with the fragments of `testApplication(…, { settings: { [LOCALE_SETTING]: "fr" } })` (`LOCALE_SETTING` from `@statewalker/system.l10n/api`), as `fragments/org.statewalker.notes-export/tests/l10n.test.ts` does.

7. **Document.** `README.md` in the module template, `docs/module-readme.md` (the template's README is a short model, hello's a full one): title, a paragraph that says what it is for, `## Provides` (the empty `provides` markers, and below them what the generated list cannot say), `## Requires`, `## Use` (a short example from its tests), `## Test`, `## Layer` (the empty `layer` markers). Run `pnpm run docs`: it fills the markers from the code; run it again whenever commands, views, settings or dependencies change. In `docs/modules.md` add a row to the fragments table ("Used by": the applications that list it, `—` until one does) and one to the sidecars table. Run `pnpm run map`. Done when `pnpm run test:repo` passes (its `module-docs` test fails on a README not current).

8. **Check** from the root, every one green:
   - `pnpm --filter @statewalker/fragment.<name> test`
   - `pnpm --filter "@statewalker/fragment.<name>..." run build`, then `pnpm --filter @statewalker/fragment.<name> typecheck`; `grep -cE "valibot|zod|: any;" fragments/<id>/dist/api.d.ts` is 0
   - `pnpm run lint:check` and `pnpm run format:check`: their exit code is the verdict (warnings in other packages are old). Fix only your folders: `pnpm exec biome check --write fragments/<id>`.
   - `pnpm run test:repo`

Then put it in an application (`compose-app`) and run it on its hosts (`run-on-hosts`).

## Rules every fragment keeps

The full list, with the reason for each, is `docs/guide/10-for-agents.md`, "The rules". The ones most often broken:

- **Halves apart.** Commands and views run in the runtime half and reach the server part only through adapters (`ctx.get(Adapter)`); the server part knows no command and no view. Tests pair the halves with `fragmentPackage(new URL("..", import.meta.url))` (`@statewalker/core.host.node/testing`), catalogs with `withServer(runtime, server, { version })`.
- **As the caller.** `ctx.get(Token)` gives an adapter acting as the call's caller, the gateway (`forward`) passes it to the server part, `ctx.command(Token)(input)` runs a command as the same caller. A view's `load` acts as the runtime, its actions as the connection's member. Acting as the runtime from an adapter is `f.asRuntime().server`, only for the fragment's own background work.
- **Cloneable values** cross RPC: plain data only.
- **Declared errors.** In a handler `fail(Token, code, data)`; in the server part `return failed(code, data)` (a thrown error loses its code across RPC); the code is in the token's `errors`.
- **Start only to listen.** `defineFragment({ …, start: (scope, f) => stop })` runs when an app runtime has assembled its workspace (each wake, each install, remove or upgrade), as the runtime's own work. Use it only when the runtime half must hear something before anyone calls it (system.jobs hears every job's end: `scope.workspace.require(Jobs).onChange(…)`), and return the function that unsubscribes. Everything a caller asks for is a command; everything another fragment asks for is an adapter.
- **Long work is a Workflow of the server part** (`add-server-part`). A step that needs the workspace (a project's files, another fragment's commands) calls the runtime half: `this.env.runtime(name, ...args)` runs the fragment's `steps[name]` as the job's starter (`fragments/org.statewalker.build/src/workflow.ts`, `index.ts`, `builds.ts`). New code does not use the wiki's older event round trip (`emit`, then `waitForEvent`).
- **React only in `client/`.** `src/` runs in every host's Worker: no React, no DOM. A `client/` folder adds `"client"` to `files`, `"./client"` to `tsconfig.json`'s `include` and `"jsx": "react-jsx"` (as `fragments/org.statewalker.build` has).
- **Texts.** English inline at each use, `await ctx.t("<key>", "English {param}", { param })`; every other language only in the sidecar.
- **Imports between fragments.** Another fragment's `/api` (or a library entry it exports); never its `src/` files. A relative import stays inside the package.
