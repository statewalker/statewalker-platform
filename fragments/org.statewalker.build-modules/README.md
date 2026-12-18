# @statewalker/fragment.build-modules

The fragment `org.statewalker.build-modules`: a builder of client modules for `org.statewalker.build` (statewalker/statewalker-root#859, the projects ADR's decision 11): each source of a web page transformed on its own into an ES module a browser loads.

## Provides

- A builder (`Builder`, id `org.statewalker.build-modules`, "Client modules"), its state in its own instance (`stateServer`): one task per source, each reading only its own file, so an edit transforms that file alone. A TypeScript, TSX, JSX or JavaScript source goes through webrun-modules' ESM transform (sucrase, imports rewritten in place: a relative import of a `.ts` file points at its `.js`, a package at the CDN) to `<path>.js` in the output folder; any other file (HTML, CSS, images) is copied. A removed source's output goes.
- Configured by the manifest's entry for it (`ModulesConfig`): `cdn` (default `https://esm.sh/`; `false` leaves packages bare, for an import map), `production` (JSX for production; development by default).
- A syntax error as the file's problem, at its line and column; its last good output stays.
- A nature, `org.statewalker.build-modules` ("Web page"): `index.html` at the project's root.
- Its builder's title translated by the sidecar `org.statewalker.build-modules.l10n` (de, fr, ru).

## Requires

- `@statewalker/fragment.build` (`Builder`, `Build`, `./builder`), `@statewalker/system.files` (`Nature`): the tokens in its `requires`.
- `@statewalker/webrun-modules`, `@statewalker/webrun-builder`, `@statewalker/webrun-files`. No Node API: it runs on every host.

## Use

An application lists it with `org.statewalker.build` (and `org.statewalker.preview` to see the page). A project names it in its manifest's `builders`, or holds an `index.html`.

## Test

`tests/app.ts` is the fragment's test application (host-free catalog in `tests/app-catalog.ts`). `tests/modules.test.ts`: a web page's modules transformed path for path, other files copied; the config (bare packages, production JSX); an edit transforming that file alone, a syntax error as its problem, a removed file's output gone. `tests/contract.test.ts`, `tests/l10n.test.ts`. Hosts: `tests/workerd.test.ts` under `workerd serve`; `tests/browser.test.ts` in a headless Chromium page, which imports what it built. `pnpm test`.
