# @statewalker/fragment.build-notebooks

Turns a Project's notebooks into a web site: each Markdown file with cells of code, or Observable Notebook Kit document, becomes a page that runs its cells in the browser, with a menu of the site's pages. It is a builder for `org.statewalker.build`, and it runs on every host.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.build-notebooks/state` | workspace | any |  |
| `org.statewalker.build/builder` | workspace | any |  |
| `org.statewalker.build/project-template` | workspace | any |  |
| `org.statewalker.build/project-template` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |
| `org.statewalker.assistant/plugin` | workspace | any |  |
| `system.files/nature` | workspace | any |  |

**Halves**

- Server part (its fragment instance): `rpc`, `page`, `module`, `fetched`.

**Requires**

`system.files/nature` (adapter), `org.statewalker.build/build` (command)
<!-- provides:end -->

- **For agents.** The skill `notebooks` (`AgentPlugin`) says how a notebook is written here: its project, its cells, its data and its site, with an example that works. An agent, here or over MCP, is told a line on it in every session, and reads it with the assistant's `read-skill`.
- An expression in the text or a cell that fails as the page runs says so in the page's console too, where the preview and an agent read it.

- A builder (`Builder`, id `org.statewalker.build-notebooks`, "Notebooks"), its state in its own instance (`stateServer`), reached through its own adapter `State` as the runtime (a build is the runtime's own work). An edit of a notebook makes its page alone; a new notebook, or a new title, makes every page, since the menu names it.
- **Notebooks.** A Markdown file (`.md`, `.markdown`) or an Observable Notebook Kit document (an `.html` file whose root is `<notebook>`, parsed with linkedom as its DOM) becomes a page at its path with `.html` (`notebooks/intro.md` → `notebooks/intro.html`), which imports notebook-kit's runtime. `@statewalker/notebook-build` compiles the cells, in the fragment's server part, with no network.
- **Cells** of a Markdown notebook are its code blocks:

  | Block | What the page shows |
  | --- | --- |
  | `js`, `ts`, `jsx`, `tsx`, `ojs`, `sql` | its result: a cell |
  | `tex`, `dot`, `mermaid` | the formula or the diagram |
  | `javascript cell`, `typescript cell`, `html cell` | its result: the editors' own mark of a cell |
  | any other language | the code, as a sample |

  A word after the language changes it: `echo` shows the code under the result, `run=false` shows the code and never runs it, `hidden` runs it and shows nothing.
- **Expressions.** `${…}` in the text shows a value, and follows the cells it reads. In code, and after a backslash, it is text.
- **The site.** Each page has the menu of the notebooks by their folders, and the outline of its own sections on a wide screen. A link to another notebook (`[next](next.md)`) goes to its page. A site with no `index` has one made for it: the list of its notebooks. The pages follow the reader's light or dark theme.
- **Links out of the project** have nowhere to go in the site, and are their text alone. A number with a title, `[1](../src/contract.md "The budget is 1200 euros")`, is a citation: it goes to the entry of that number in a list whose entries begin with such links, and shows the words.
- **Modules.** A cell imports the project's own TypeScript or JavaScript (`import { x } from "./lib/x.ts"`, or `"/lib/x.ts"` from the project's root), and packages (`npm:d3`), which come from the CDN (**Packages**, below). **Code goes to the site only when a cell, a page's script (`<script src>`, or the imports of a module script written in it) or a module of theirs imports it**: what runs on a server is not published by lying in the project. Neither are `package.json`, lock files, and TypeScript's and Wrangler's configuration.
- **Packages.** The site has the packages its pages use itself, in `_npm`: what the cells and modules import, what they use of notebook-kit's library (`d3`, `Plot`, `tex`, …), with everything those import, and the style sheets. An open page asks no other server. Each file is fetched once, from the CDN, and kept in the builder's instance: the next build of any project needs no network. A package named with no exact version is asked for again when it is a week old and what the site needs changes, or in a full build; name one (`npm:d3@7.9.0`) to stay on it. What can't be fetched, or is larger than 12 MB, is read on the CDN when the page is opened, and the build warns of it. So are an address a cell makes as it runs, and another server's module; and DuckDB, in an application that has no `org.statewalker.sql-tables` or does not ship its files.
- **Search.** A site of several pages has a search box over its menu. It finds the sections that hold words beginning as the ones typed, in their text, their title or their page's, whatever their case and accents. What it searches is the text as written, in `_search.json`; the values of cells are not in it.
- **SQL.** Where the application has [`org.statewalker.sql-tables`](../org.statewalker.sql-tables), a `sql` cell asks the same tables as the editor's queries: those of the first `.database.json` in the notebook's folder, else of the data files there.

  | Cell | What it asks |
  | --- | --- |
  | `sql` | the folder's tables, as the page runs; its rows are shown as a table |
  | `sql output=days` | the same; the rows are `days` for the other cells |
  | `sql save output=days` | the same, once, when the site is built: the page has the answer alone |
  | `sql database=../data/shop.database.json` | the tables of that database |

  `${…}` in a query gives it a value of the page: it is bound, never a part of the SQL. A saved query can't have one. In another cell, `db.query("select …")` asks the folder's tables too, and `DuckDBClient.of({ days: FileAttachment("days.csv") })` makes tables of its own. A notebook that declares its own `db` keeps it.
- **What a page needs for SQL** is in the site, in `_sql`: DuckDB and its extensions, 10 MB, loaded when a cell first asks. A site whose answers are all saved has none of it but 3 KB. The page reads whole data files, so a large one is better asked with `save`: up to 100,000 rows and 10 MB of answer. A saved answer is asked again when its data changes; one that fails is a problem at the cell's line, and the last good one stays.
- **Private data.** A page reads its tables from the site, so they are published with it. To keep a source out, name it in `exclude` and save the answers: they still read it. So whoever may write a notebook of the project can publish answers from any of its files. A database may name files of other projects too: a site has nothing of those, and the build says so.
- **Data.** Any other file is copied: `FileAttachment("data.csv")` reads it, from the page's own folder. A file that another fragment draws (a view `Picture` for its extension, as `.drawing` has) is a picture too: `plan.drawing.svg` stands beside it, and `![Plan](plan.drawing)` shows it. A removed file's output goes, as it was written (a plain `.htm` copied as itself). A page is one file's: an `.html` of its own before a notebook of its name, `.md` before `.markdown` before a Notebook Kit `.htm`; the notebook that loses is a problem and writes nothing, and builds the page when the file before it goes.
- **In the editor.** The Markdown editor shows a notebook's own page beside its text (`pageOf`, through the previewer): the cells run there as in the built site, on the session's origin and with what its reader may read, and a save shows at once. No cell needs the `cell` mark in a project of notebooks.
- **Debugging.** A page's cells are a module of their own beside it (`intro.html.js`) with a source map to the notebook. What a cell logs, its error and a breakpoint are at their line of the Markdown file, in the previewer's Console and in the browser's developer tools.
- **Places.** A page's `main` names its notebook (`data-source-file`), and each block of text and each cell its line there (`data-source-line`), so the preview can say where a chosen element is written.
- **Problems.** A cell, an expression or a module that does not compile is a problem at its line in the source; the page shows the error in its place and runs the rest. So is an import of a file that is not there.
- Configured by the manifest's entry for it (`NotebooksConfig`), each optional:

  | Key | What it sets | Default |
  | --- | --- | --- |
  | `title` | the site's title | the project's name |
  | `pages` | the menu: paths, `{ "name", "path" }`, or groups `{ "name", "pages" }` | the notebooks by their folders |
  | `exclude` | files that never go to the site, as `.gitignore` names them | none |
  | `styles` | the one stylesheet every page links | notebook-kit's, light and dark |
  | `cdn` | where packages come from | `https://esm.sh/` |
  | `packages` | `"cdn"`: the pages read their packages on the CDN | the site has them |
  | `runtime` | notebook-kit's runtime module | its build on the CDN (`DEFAULT_RUNTIME`) |

- A nature, "Notebooks": a `notebooks` folder in the project.
- Two templates for "New Project…" (`src/templates.ts`). "Dashboard" is a page with a control, a chart and a table over data that a script of the project makes (it is offered where `org.statewalker.scripts` is). "Report" is a text whose figures and tables are computed from a CSV file.
- Two help pages: how a notebook is written, and where its data comes from.
- Its texts are translated by the sidecar `org.statewalker.build-notebooks.l10n` (de, fr, ru).

## Requires

- `@statewalker/fragment.build` (`Builder`, `Build`, `./builder`), `@statewalker/system.files` (`Nature`), `@statewalker/system.workbench` (`HelpSource`).
- `@statewalker/notebook-build` (and its peers `@statewalker/webrun-builder`, `@statewalker/webrun-files`, `@statewalker/webrun-modules`), `linkedom`, `markdown-it`. No Node API: it runs on every host.
- A build that puts packages in the site reaches the CDN from the fragment's server part. With `"packages": "cdn"` the pages do, and on a cross-origin isolated page the CDN must allow it (CORS); esm.sh does.

- Optional: `@statewalker/fragment.sql-tables` (`SqlSites`) for `sql` cells over the project's files. The application ships what the sites have of it ([how](../org.statewalker.sql-tables/README.md#requires)).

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

A notebook, `index.md`, and its site's entry in the manifest:

````md
# Weather

It was ${high} °C at most.

```js
import { celsius } from "./lib/units.ts";
const days = await FileAttachment("paris.csv").csv({ typed: true });
const high = d3.max(days, (d) => d.high);
```

```js echo
Plot.barY(days, { x: "month", y: "high" }).plot()
```
````

```json
{
  "name": "lab",
  "builders": [
    { "id": "org.statewalker.build-notebooks", "title": "Weather lab", "pages": ["index.md", "details/months.md"] }
  ]
}
```

An application includes it by listing `org.statewalker.build-notebooks` in `Application.fragments`, with `org.statewalker.build` (and `org.statewalker.preview` to see the pages).

## Test

`tests/app.ts` is the fragment's test application (its catalog host-free in `tests/app-catalog.ts`).

- `tests/notebooks.test.ts`: Markdown and Notebook Kit notebooks become pages; `npm:` imports go to the CDN; data is copied; the config (CDN, runtime); the nature; an edit rebuilds that notebook alone; a cell that does not compile is its problem at its line, gone when fixed; a removed notebook's page goes; a plain `.htm` copied and removed as itself; a notebook whose page is another file's a problem; when the file that owns a page goes, the next one's page stays; a file that another fragment draws is a picture in the pages.
  The site: the menu follows a new notebook, an edit makes one page; the manifest's title and menu; the index of a site that has none; the modules cells import, and they alone.
- `tests/page.test.ts`: a page from its text: cells and samples, expressions, `echo` and `run=false`, diagrams, the outline, the styles, an error's line.
- `tests/sql.test.ts`: what `sql` cells are compiled to; the site's data, engine and saved answers, asked again when the data changes; what a site can't have, told at the cell's line.
- `tests/contract.test.ts`: the fragment contributes its adapter, its builder, its templates, its help and its nature, its state in its instance; its runtime half carries no compiler. `tests/l10n.test.ts`: the sidecar.
- `tests/workerd.test.ts`: under `workerd serve`, with Notebook Kit's HTML parsed through linkedom in the Worker.
- `tests/browser.test.ts`: in a headless Chromium page, which runs a built cell.

`pnpm test`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`org.statewalker.assistant`](../org.statewalker.assistant), [`org.statewalker.build`](../org.statewalker.build), [`org.statewalker.sql-tables`](../org.statewalker.sql-tables), [`system.files`](../system.files), [`system.workbench`](../system.workbench).
- Used by: [`apps/code-studio`](../../apps/code-studio), [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
