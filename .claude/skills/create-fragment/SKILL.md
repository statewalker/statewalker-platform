---
name: create-fragment
description: Create a new fragment of the StateWalker platform in fragments/: its package, api.ts, server and client halves, l10n sidecar, README and test application, red then green. Use when adding a fragment or starting one from org.statewalker.hello.
---

# Create a fragment

A **fragment** is one package in `fragments/<id>/`: a manifest (`defineFragment`), its contract (`src/api.ts`), its runtime half (commands, views, adapters), an optional server half (its own instance, a Durable Object on every host) and a client half for the page. An application is a list of fragments (`compose-app`).

The model to copy is `fragments/org.statewalker.hello`: a view, commands for people, agents and MCP, a setting, a server half. `org.statewalker.todos` is the same shape without the setting. Neither has a sidecar; `fragments/org.statewalker.search.l10n` is the sidecar to copy. The layout, `package.json` fields, README sections and import rules are checked by `tests/architecture.test.ts` and `tests/apps.test.ts`: run them, they say what is missing.

## Steps

1. **Name it.** Id `org.statewalker.<name>` (kebab-case `<name>`), folder `fragments/<id>`, package `@statewalker/fragment.<name>`. `system.*` ids are the platform's own. Done when `ls fragments` shows the id free.

Run every command from the repository's root.

2. **Copy hello**, its tracked files only: `mkdir fragments/<id> && git archive HEAD:fragments/org.statewalker.hello | tar -x -C fragments/<id>`. In `package.json` rename `name`, `description` (one sentence starting "The fragment `<id>`:", the repo map prints it), `homepage` and `repository.directory`. Then `pnpm install` and `pnpm --filter "@statewalker/fragment.<name>^..." run build` (its dependencies' `dist/`: without them vitest fails with `Failed to resolve entry for package`). Done when `pnpm --filter @statewalker/fragment.<name> test` runs hello's tests green.

3. **Write the contract** in `src/api.ts`: `ID = "<id>"`, one command token per command (`add-command`), each view's id and type (`add-view`), the adapter tokens other fragments use (`add-adapter`), the data types they carry. Every key is `${ID}/<local>`. `api.ts` imports only `@statewalker/core.kernel`'s tokens, schema and storage types and other fragments' `/api`. Then empty hello's role files so the package still imports: `src/index.ts` becomes `defineFragment({ id: ID, version: "1.0.0", title: "<Title>", requires: [L10n, Views], contributes: () => [] })`, and `commands.ts`, `views.ts`, `server.ts` and `client.ts` lose hello's code; without settings, `export type Link = FragmentLink<typeof server>` (as `org.statewalker.todos/src/server.ts`). In `package.json`, drop hello's `@statewalker/system.workbench` devDependency unless the tests set a setting, and add `@statewalker/core.access` when they call as an agent. Done when `api.ts` names everything the fragment offers, nothing of hello is left in `src/`, and the package imports.

4. **Red.** Rewrite each of hello's tests: `tests/contract.test.ts` (the id is `api.ID`; every command under it; which ones `expose` agents) and `tests/app.test.ts`: every command driven through the fragment's own test application, as in [TESTING.md](TESTING.md), and `tests/client.test.ts` (the surface the client half names). Delete hello's assertions. Run the tests. Done when they fail for the right reason (`No command "<id>/…"`, a wrong value), never on an import or a typo.

5. **Green.** Write one file per role, as hello has them:
   - `src/server.ts`: `defineServer({ method: (ctx, ...args) => … })`, state in `ctx.kv` (or `ctx.storage`, SQLite tables of its own); `export type Link = FragmentLink<typeof server, Settings>`.
   - `src/commands.ts`: `commands(f: Link)` and `menus()` (`add-command`).
   - `src/views.ts`: `views(f: Link)` (`add-view`).
   - `src/client.ts` (or `client/client.tsx` for React components): `activate(renderer)` (`add-view`).
   - `src/index.ts`: `export default defineFragment({ id: ID, version, title, client, requires, server, settings, contributes: (f) => [...] })`. `requires` lists the adapter tokens it needs (`L10n`, `Views`, …); `client` is `{ source: "client.ts", components: [] }` or `{ source: "../client/client.tsx", components: [<names>] }`.

   Done when every test of step 4 passes, unchanged.

6. **Languages.** Copy `fragments/org.statewalker.search.l10n` to `fragments/<id>.l10n` (`git archive`, as in step 2), keeping its shape: no `tests/`, no `test` scripts, a README of its title and one sentence only: package `@statewalker/fragment.<name>.l10n` depending on the fragment, `src/index.ts` is `defineSidecar({ of: ID, locales: { de, fr, ru } })`, and `de.json`, `fr.json`, `ru.json` hold the same keys: every `t("<key>", …)` the fragment asks, plus the keys the chrome derives from its contributions (`menus.<menu>.<command id>`, `settings.<key>.title`, `settings.<key>.description`, `settingsGroups.<group id>.title`). First copy `fragments/org.statewalker.search/tests/l10n.test.ts` into the fragment's `tests/` and see it red (no `<locale>.json` yet), then write the sidecar; and make it this fragment's: the sidecar's folder, the derived keys this fragment's contributions make (search's `menus.view.org.statewalker.search/show` becomes yours), its header comment. `pnpm install`. Done when that test passes and `pnpm run test:repo` (its `l10n-complete` test) passes. To see the texts in a runtime too (a view's labels, a job's title or log in French), do not import the sidecar into the fragment's tests: the sidecar depends on the fragment, so a dev dependency back would make a cycle (and its package does not resolve from the fragment's tests). Build a sidecar of the test's own from the sidecar's file instead: `defineSidecar({ of: ID, locales: { fr: JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "<id>.l10n", "src", "fr.json"), "utf8")) } })`, listed with the fragments of `testApplication(…, { settings: { [LOCALE_SETTING]: "fr" } })` (`LOCALE_SETTING` from `@statewalker/system.l10n/api`). `fragments/org.statewalker.notes-export/tests/l10n.test.ts` does both.

7. **Document.** `README.md` in the module template, `docs/module-readme.md` (hello's README is the model): `# @statewalker/fragment.<name>`, a paragraph that says what it is for, then `## Provides` (the empty `provides:begin`/`provides:end` markers, and below them what the generated list cannot say), `## Requires`, `## Use` (a short example from its tests), `## Test`, `## Layer` (the empty `layer` markers). Run `pnpm run docs`: it fills the markers from the code. Run it again whenever its commands, views, settings or dependencies change. In `docs/modules.md` add a row to the fragments table (its "Used by": the applications that list it, `—` until one does) and one to the sidecars table ("Host fragment | Sidecar | Languages | Used by"); no test checks these rows. Run `pnpm run map` to update the root README's map. Done when `pnpm run test:repo` passes (its `module-docs` test fails on a README not current).

8. **Check** from the root, every one green:
   - `pnpm --filter @statewalker/fragment.<name> test`
   - `pnpm --filter "@statewalker/fragment.<name>..." run build`, then `pnpm --filter @statewalker/fragment.<name> typecheck` and `pnpm --filter @statewalker/fragment.<name>.l10n typecheck` (types of sibling packages come from their `dist/`)
   - `pnpm run lint:check` and `pnpm run format:check`: their exit code is the verdict (warnings in other packages are old). Fix only your folders: `pnpm exec biome check --write fragments/<id> fragments/<id>.l10n`.
   - `pnpm run test:repo`

Then put it in an application (`compose-app`) and run it on its hosts (`run-on-hosts`).

## Rules every fragment keeps

- **Start only to listen.** `defineFragment({ …, start: (scope, f) => stop })` runs when an app runtime has assembled its workspace (each wake, each install, remove or upgrade, the old one stopped first), as the runtime's own work. Use it only when the runtime half must hear something before anyone calls it (system.jobs hears every job's end to notify its starter: `scope.workspace.require(Jobs).onChange(…)`), and return the function that unsubscribes. Everything a caller asks for is a command; everything another fragment asks for is a provided adapter, created when required.
- **A job that needs the workspace.** A Workflow's steps reach only the fragment's instance (`env.server`). When a step needs a project's files or another fragment's commands, it calls the runtime half: `this.env.runtime(name, ...args)` runs the fragment's `steps[name]` in the app runtime, as the job's starter (`scope.caller`: guard what it reads and writes with it, as a command does), and answers its result (give the step retries and keep it safe to run again: a restart cuts it); the build fragment's builds are the worked example (`fragments/org.statewalker.build/src/workflow.ts`, `index.ts`, `builds.ts`). Or it asks through the instance (`emit`, heard by `f.on` in `start`) and waits for the answer as an event (`waitForEvent`, sent by the instance's `sendEvent`), as the wiki's background re-index does (`fragments/org.statewalker.wiki/src/workflow.ts`, `background.ts`). core.kernel's README, the Jobs item, has both.

- **React only in `client/`.** `src/` runs in every host's Worker: no React, no DOM. A `client/` folder adds `"client"` to `files`, `"./client"` to `tsconfig.json`'s `include` and `"jsx": "react-jsx"` (as `fragments/org.statewalker.build` has).
- **Per caller.** Results and events reach a caller filtered for them. A member's own data is kept and read under that member (`add-command`, step 3); data derived from resources is read through `f.for(scope.caller).server`, whose method drops what `ctx.access.check(uris)` calls `hidden`. An agent gets a command only through `expose`, and never more than its user.
- **Texts.** English inline at each use, `t("<key>", "English {param}", { param })`, with `t` from `workspace.require(L10n).translator(ID)`; every other language only in the sidecar.
- **Imports between fragments.** Another fragment's `/api` (or a library entry it exports); never its `src/` files. A relative import stays inside the package.
