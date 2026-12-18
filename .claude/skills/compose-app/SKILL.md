---
name: compose-app
description: Compose an application of the StateWalker platform in apps/: copy apps/template, list its fragments and their l10n sidecars, its brand and layout, its page styles, its tests and scenario, and fragments added or removed while it runs. Use when starting an app, adding a fragment to an app, or offering fragments to install at run time.
---

# Compose an application

An **application** is a code-free configuration of fragments in `apps/<name>/`: which fragments it runs, its brand, setting defaults and the views its page opens (`application.ts`), and what its hosts can run (`catalog.ts`: the application, its fragments and those it offers, with their language sidecars). The rest of the folder is its hosts' entries, its page, its scripts and its tests, and nothing else (`tests/apps.test.ts` checks the files). `apps/template` is the one to copy: `apps/template/README.md` explains each file.

## Steps

1. **Copy the template**, its tracked files only: `mkdir apps/<name> && git archive HEAD:apps/template | tar -x -C apps/<name>`. Replace what is the template's own: `tests/hello.test.ts` (step 5 writes its own), `tests/screenshots/*.png` (delete; `run-on-hosts` takes new ones), `README.md`, and hello in `application.ts`, `catalog.ts`, `package.json`, `scripts/scenario.ts`, `scripts/run.ts` and `web/styles.css` when the application does not run it. Rename `template` in: `package.json` (`@statewalker/<name>.app`), `scripts/build.ts` (`name` of its `HostApp`), `wrangler.jsonc` (`name`), `scripts/scenario.ts` (the runtime `alice/<name>`), `web/cellb-host.ts` (`serveBrowserHost({ name: "<name>" })`), `web/main.tsx` (the runtime), `scripts/run.ts` (`runtime=layout/<name>`), `web/index.html` (`<title>`), and `templateApp`/`templateScenario` to names of its own. Done when `grep -rn template apps/<name> --exclude-dir=node_modules` shows only what you mean to keep.

2. **Name and list its fragments** in `application.ts`: `id` (`org.statewalker.app.<name>`), `title`, `branding`, `fragments` (by their `ID`s from each `/api`: `system.l10n`, `system.workbench`, and `system.files` when it uses projects, then its own), `settings` (`"<fragment id>/<key>": value`) and `layout` (the views the page opens, `[{ command: ShowX.id }]`). Done when every fragment it runs is listed, each after those it requires.

3. **The catalog** in `catalog.ts`: `newCatalog([app], [...fragments, ...sidecars, ...offered])`, every fragment of the application with its `<id>.l10n` sidecar (`import texts from "@statewalker/fragment.<name>.l10n"`). Add each package to `package.json` `dependencies` (`"workspace:^"`) and run `pnpm install` at the root. Done when the catalog names each fragment and sidecar.

4. **The page's styles** in `web/styles.css`: one `@source "../../../fragments/<id>/src";` per fragment, and `.../<id>/client` for one with a React client half (Tailwind drops the classes of a folder it does not scan). Done when `pnpm run test:repo` (its apps test) passes.

5. **Red, then green, in process.** First build what it uses: `pnpm --filter "@statewalker/<name>.app^..." run build` (its tests import devkit's `./hosts` from `dist/`). `tests/<fragment>.test.ts` runs the application's own catalog on `localHost(catalog)` (`@statewalker/core.host.node`), as `apps/template/tests/hello.test.ts` does: create the runtime of the application, run the fragment's commands, open its views on a `Subscriber`. `h.api(…)` calls as the runtime's own work, with no member: a fragment with a member's data is driven as a member through the edge, `viaFetch(h.fetch, devLogin(h.fetch))` (`@statewalker/devkit.app-shell.node/hosts`), as `apps/template/tests/scenario.test.ts` does. Its part of the cross-host scenario goes in `scripts/scenario.ts` (`tests/scenario.test.ts` runs it in process; `run-on-hosts` runs it on each host). Done when `pnpm --filter @statewalker/<name>.app test` passes.

6. **Fragments added and removed at run time.** A fragment the application does not list, but its catalog has, is **offered**: the runtime's owner installs and removes it while the runtime runs, with the runtime methods `install` and `remove` (`h.api("runtime", RT, "install", id)`; the page does the same). Its commands, menus, views and agents' tools come and go with it; its instance's data stays and returns with it. A fragment that needs one the runtime lacks asks the owner with `RuntimeApi.proposeInstall(ids, { reason })`, which installs nothing. Test it as `apps/notes/tests/notes-export.test.ts` does: absent, installed (its command runs), removed (`No command`), installed again (its data back). Done when that test passes.

7. **Record it.** `README.md` (what it is, its views, "What the tests show"), a row in `apps/README.md`, its section in `docs/modules.md` (`### apps/<name>`), and its hosts in the `apps` matrix of `.github/workflows/ci.yml` (`- { app: <name>, host: node }`, one per host it supports). Done when `pnpm run test:repo` passes and `grep "app: <name>," .github/workflows/ci.yml` lists each host (no test checks the matrix).

Then run it on its hosts and take its screenshots: `run-on-hosts`.
