# @statewalker/fragment.build-modules

Builds a web page's sources into ES modules a browser loads, with no bundler: each TypeScript, TSX, JSX or JavaScript file is transformed on its own, a stylesheet that imports Tailwind gets the rules its classes need, and every other file is copied, path for path, into the project's output folder. It is a builder for `org.statewalker.build`, and it runs on every host.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.build-modules/state` | workspace | any |  |
| `org.statewalker.build/builder` | workspace | any |  |
| `system.files/nature` | workspace | any |  |
| `org.statewalker.build/project-template` | workspace | any |  |

**Halves**

- Server part (its fragment instance): `rpc`, `transform`, `style`.

**Requires**

`system.files/nature` (adapter), `org.statewalker.build/build` (command)
<!-- provides:end -->

- A builder (`Builder`, id `org.statewalker.build-modules`, "Client modules"), its state in its own instance (`stateServer`), reached through its own adapter `State` as the runtime (a build is the runtime's own work): one task per source, each reading only its own file, so an edit transforms that file alone. A module (`MODULE_EXTENSIONS`) goes through webrun-modules' ESM transform in the fragment's server part (sucrase; imports rewritten in place: a relative import of a `.ts` file points at its `.js`, a package at the CDN) to its path with `.js` (`main.ts` → `main.js`); any other file (HTML, CSS, images) is copied. A removed source's output goes.
- A stylesheet with `@import "tailwindcss"` is made by Tailwind from the classes that the page and its modules name. An edit that names no new class leaves it as it is. A class has to be written whole: one put together from parts is not found.
- A package is taken from the CDN in the version that the project's `package.json` asks for (`react@^19.0.0`), or in its last one when none is given.
- A project template, "App": a page in React and Tailwind, with controls and named colours of its own (light and dark), and a script behind it that keeps its rows in a table. Its `AGENTS.md` tells a person or an agent what goes where. Its script needs `org.statewalker.scripts`.
- Configured by the manifest's entry for it (`ModulesConfig`): `root` (the folder of the pages, `client`: it alone is built, at the root of the output, so what a server keeps beside it is no page; default the whole project), `cdn` (default `https://esm.sh/`; `false` leaves packages bare, for an import map), `production` (JSX for production; development by default), `sourcemap` (by default unless `production`: `main.js.map` beside `main.js`, its source inside, so that a browser's debugger shows the source), `include` (the files and folders to take, such as `["index.html", "src"]`; by default the whole project).
- A syntax error is the file's problem, at its line and column; its last good output stays.
- A nature, "Web page": `index.html` at the project's root. A project with it, or whose manifest's `builders` name this builder, is built by it.
- Its builder's title and its template are translated by the sidecar `org.statewalker.build-modules.l10n` (de, fr, ru).

## Requires

- `@statewalker/fragment.build` (`Builder`, `Build`, `./builder`), `@statewalker/system.files` (`Nature`).
- `@statewalker/webrun-modules`, `@statewalker/webrun-tailwind`, `@statewalker/webrun-builder`, `@statewalker/webrun-files`. No Node API: it runs on every host.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import buildRuntime from "@statewalker/fragment.build";
import { Build } from "@statewalker/fragment.build/api";
import { server as buildServer } from "@statewalker/fragment.build/server";
import modulesRuntime from "@statewalker/fragment.build-modules";
import { server as modulesServer } from "@statewalker/fragment.build-modules/server";
import files from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import { ReadFile, WriteFile } from "@statewalker/system.files/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

// each fragment's two halves are built and loaded apart: pair them (a host's loader does the same)
const build = withServer(buildRuntime, buildServer);
const modules = withServer(modulesRuntime, modulesServer);
const app = await testApplication([
  l10n,
  workbench,
  withServer(files, filesServer),
  build,
  modules,
]);
const write = (path: string, text: string) => app.run(WriteFile, { uri: `resource://notes/site/${path}`, text });
await write(".project/manifest.json", JSON.stringify({ name: "site" }));
await write("index.html", '<script type="module" src="main.js"></script>');
await write("main.ts", 'import { x } from "./lib.ts";\nconst n: number = x;\n');
await write("lib.ts", "export const x = 1;\n");
await app.run(Build, { project: "site" }); // { builds: [{ builder: "org.statewalker.build-modules", state: "ok", … }] }
await app.run(ReadFile, { uri: "resource://notes/site/build/main.js" }); // { text: 'import { x } from "./lib.js";\nconst n = x;\n', … }
```

An application includes it by listing `org.statewalker.build-modules` in `Application.fragments`, with `org.statewalker.build` (and `org.statewalker.preview` to see the page).

## Test

`tests/app.ts` is the fragment's test application (its catalog host-free in `tests/app-catalog.ts`).

- `tests/modules.test.ts`: a web page has the nature, its modules transformed path for path, its other files copied; the config (bare packages, production JSX); an edit transforming that file alone, a syntax error as its problem, a removed file's output gone; Tailwind's styles, a package's version, and what `include` leaves out. The template is built, asked and deployed in `org.statewalker.deploy`'s `tests/templates.test.ts`.
- `tests/contract.test.ts`: the fragment contributes its adapter, its builder and its nature, its state in its instance; its runtime half carries no compiler. `tests/l10n.test.ts`: the sidecar.
- `tests/workerd.test.ts`: the same under `workerd serve`.
- `tests/browser.test.ts`: in a headless Chromium page, which imports what it built.

`pnpm test`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`org.statewalker.build`](../org.statewalker.build), [`system.files`](../system.files).
- Used by: [`apps/code-studio`](../../apps/code-studio), [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
