# @statewalker/fragment.build-notebooks

The fragment `org.statewalker.build-notebooks`: a builder of notebooks for `org.statewalker.build` (statewalker/statewalker-root#859, the projects ADR's decision 11). Each notebook of a project becomes a page that runs its cells in the browser.

## Provides

- A builder (`Builder`, id `org.statewalker.build-notebooks`, "Notebooks"), its state in its own instance (`stateServer`). One task per source, each reading only its own file, so an edit rebuilds that notebook alone.
  - A notebook, either a Markdown file (`.md`, whose fenced `js`/`ts`/`jsx`/`tsx`/`ojs`/`sql` blocks are cells) or an Observable Notebook Kit document (an `.html` file whose root is `<notebook>`, parsed with linkedom as its DOM), goes through `@statewalker/notebook-build`'s stages. They parse it, pin its `npm:` imports to the CDN (no module server and no network at build time), transpile its cells, and render `<path>.html`, which imports notebook-kit's runtime.
  - Any other file is copied (a notebook's data and attachments). A removed file's output goes, as it was written (a plain `.htm` copied as itself). A page is one file's: an `.html` of its own before a notebook of its name, `.md` before `.markdown` before a Notebook Kit `.htm`; the notebook that loses is a problem and writes nothing, and builds the page when the file before it goes.
- Configured by the manifest's entry for it (`NotebooksConfig`): `cdn` (default `https://esm.sh/`), `runtime` (notebook-kit's runtime module; default its build on the CDN, `DEFAULT_RUNTIME`), `styles` (a stylesheet every page links; default notebook-kit's own).
- A cell that does not compile is the notebook's problem, at its line in the source; the page shows the error in that cell.
- A nature, `org.statewalker.build-notebooks` ("Notebooks"): a `notebooks` folder in the project.
- Its builder's title translated by the sidecar `org.statewalker.build-notebooks.l10n` (de, fr, ru).

## Requires

- `@statewalker/fragment.build` (`Builder`, `Build`, `./builder`), `@statewalker/system.files` (`Nature`): the tokens in its `requires`.
- `@statewalker/notebook-build` (and its peers `@statewalker/webrun-builder`, `@statewalker/webrun-files`, `@statewalker/webrun-modules`), `linkedom`. No Node API: it runs on every host.

## Use

An application lists it with `org.statewalker.build` (and `org.statewalker.preview` to see the pages). A project names it in its manifest's `builders`, or holds a `notebooks` folder. The pages load notebook-kit's runtime and their packages from the CDN. On a cross-origin isolated page, the CDN must allow it (CORS); esm.sh does.

## Test

`tests/app.ts` is the fragment's test application (host-free catalog in `tests/app-catalog.ts`).
- `tests/notebooks.test.ts`: Markdown and Notebook Kit notebooks become pages; `npm:` imports go to the CDN; data is copied; the config (CDN, runtime); the nature; an edit rebuilds that notebook alone; a cell that does not compile is its problem at its line, gone when fixed; a removed notebook's page goes; a plain `.htm` removed as itself; a notebook whose page is another file's a problem.
- `tests/contract.test.ts`, `tests/l10n.test.ts`.
- Hosts: `tests/workerd.test.ts` runs under `workerd serve`, with Notebook Kit's HTML parsed through linkedom in the Worker. `tests/browser.test.ts` runs in a headless Chromium page, which runs a built cell.

`pnpm test`.
