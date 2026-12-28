# @statewalker/fragment.build-notebooks

Turns a Project's notebooks into web pages that run their cells in the browser: a Markdown file whose code blocks are cells, or an Observable Notebook Kit document, becomes an `.html` page in the output folder. It is a builder for `org.statewalker.build`, and it runs on every host.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.build-notebooks/state` | workspace | any |  |
| `org.statewalker.build/builder` | workspace | any |  |
| `system.files/nature` | workspace | any |  |

**Halves**

- Server part (its fragment instance): `rpc`, `page`.

**Requires**

`system.files/nature` (adapter), `org.statewalker.build/build` (command)
<!-- provides:end -->

- A builder (`Builder`, id `org.statewalker.build-notebooks`, "Notebooks"), its state in its own instance (`stateServer`), reached through its own adapter `State` as the runtime (a build is the runtime's own work). One task per source, each reading only its own file, so an edit rebuilds that notebook alone.
  - A notebook, either a Markdown file (`.md`, whose fenced `js`/`ts`/`jsx`/`tsx`/`ojs`/`sql` blocks are cells) or an Observable Notebook Kit document (an `.html` file whose root is `<notebook>`, parsed with linkedom as its DOM), goes through `@statewalker/notebook-build`'s stages, in the fragment's server part. They parse it, pin its `npm:` imports to the CDN (no module server and no network at build time), transpile its cells, and render a page at its path with `.html` (`notebooks/intro.md` → `notebooks/intro.html`), which imports notebook-kit's runtime.
  - Any other file is copied (a notebook's data and attachments). A removed file's output goes, as it was written (a plain `.htm` copied as itself). A page is one file's: an `.html` of its own before a notebook of its name, `.md` before `.markdown` before a Notebook Kit `.htm`; the notebook that loses is a problem and writes nothing, and builds the page when the file before it goes.
- Configured by the manifest's entry for it (`NotebooksConfig`): `cdn` (default `https://esm.sh/`), `runtime` (notebook-kit's runtime module; default its build on the CDN, `DEFAULT_RUNTIME`), `styles` (a stylesheet every page links; default notebook-kit's own).
- A cell that does not compile is the notebook's problem, at its line in the source; the page shows the error in that cell.
- A nature, "Notebooks": a `notebooks` folder in the project.
- Its builder's title is translated by the sidecar `org.statewalker.build-notebooks.l10n` (de, fr, ru).

## Requires

- `@statewalker/fragment.build` (`Builder`, `Build`, `./builder`), `@statewalker/system.files` (`Nature`).
- `@statewalker/notebook-build` (and its peers `@statewalker/webrun-builder`, `@statewalker/webrun-files`, `@statewalker/webrun-modules`), `linkedom`. No Node API: it runs on every host.
- The pages load notebook-kit's runtime and their packages from the CDN. On a cross-origin isolated page, the CDN must allow it (CORS); esm.sh does.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import buildRuntime from "@statewalker/fragment.build";
import { Build } from "@statewalker/fragment.build/api";
import { server as buildServer } from "@statewalker/fragment.build/server";
import notebooksRuntime from "@statewalker/fragment.build-notebooks";
import { server as notebooksServer } from "@statewalker/fragment.build-notebooks/server";
import files from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import { ListFiles, WriteFile } from "@statewalker/system.files/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

// each fragment's two halves are built and loaded apart: pair them (a host's loader does the same)
const build = withServer(buildRuntime, buildServer);
const notebooks = withServer(notebooksRuntime, notebooksServer);
const app = await testApplication([
  l10n,
  workbench,
  withServer(files, filesServer),
  build,
  notebooks,
]);
const write = (path: string, text: string) => app.run(WriteFile, { uri: `resource://notes/lab/${path}`, text });
await write(".project/manifest.json", JSON.stringify({ name: "lab" }));
await write("notebooks/intro.html", '<notebook><title>Intro</title><script type="module">display(1 + 1);</script></notebook>');
await app.run(Build, { project: "lab" }); // { builds: [{ builder: "org.statewalker.build-notebooks", state: "ok", … }] }
await app.run(ListFiles, { uri: "resource://notes/lab/build/notebooks" }); // intro.html
```

An application includes it by listing `org.statewalker.build-notebooks` in `Application.fragments`, with `org.statewalker.build` (and `org.statewalker.preview` to see the pages).

## Test

`tests/app.ts` is the fragment's test application (its catalog host-free in `tests/app-catalog.ts`).

- `tests/notebooks.test.ts`: Markdown and Notebook Kit notebooks become pages; `npm:` imports go to the CDN; data is copied; the config (CDN, runtime); the nature; an edit rebuilds that notebook alone; a cell that does not compile is its problem at its line, gone when fixed; a removed notebook's page goes; a plain `.htm` copied and removed as itself; a notebook whose page is another file's a problem; when the file that owns a page goes, the next one's page stays.
- `tests/contract.test.ts`: the fragment contributes its adapter, its builder and its nature, its state in its instance; its runtime half carries no compiler. `tests/l10n.test.ts`: the sidecar.
- `tests/workerd.test.ts`: under `workerd serve`, with Notebook Kit's HTML parsed through linkedom in the Worker.
- `tests/browser.test.ts`: in a headless Chromium page, which runs a built cell.

`pnpm test`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`org.statewalker.build`](../org.statewalker.build), [`system.files`](../system.files).
- Used by: nothing.
<!-- layer:end -->
