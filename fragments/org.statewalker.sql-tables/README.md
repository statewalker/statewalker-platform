# @statewalker/fragment.sql-tables

Data files asked in SQL: a CSV, TSV, Parquet, JSON, Arrow or Excel file opens as tables, alone or with others in one database, with an editor that completes tables, columns and functions, and the rows of each answer below it as a table or a chart. Agents and MCP clients ask the same questions through commands, with no page open. The engine is DuckDB, as one WebAssembly build for the page and for every host.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.sql-tables/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `query` | Query Files with SQL | read | agent, mcp | `not-found`, `not-a-table`, `old-excel`, `unreadable`, `too-large`, `not-made`, `no-engine`, `no-time`, `no-memory`, `stopped`, `not-a-database`, `sql`, `no-query` |
| `tables` | Tables of Data Files | read | agent, mcp | `not-found`, `not-a-table`, `old-excel`, `unreadable`, `too-large`, `not-made`, `no-engine`, `no-time`, `no-memory`, `stopped`, `not-a-database` |
| `save` | Save a SQL Answer as a File | write | agent, mcp | `not-found`, `not-a-table`, `old-excel`, `unreadable`, `too-large`, `not-made`, `no-engine`, `no-time`, `no-memory`, `stopped`, `not-a-database`, `sql`, `no-query`, `nobody-to-ask`, `declined`, `not-saved-so`, `exists`, `answer-large` |
| `stop` | Stop SQL Queries | read | agent, mcp |  |
| `databases` | Databases and Data Files | read | agent, mcp |  |
| `make` | New SQL Database from Files | write | agent, mcp | `not-found`, `not-a-table`, `old-excel`, `unreadable`, `too-large`, `not-made`, `no-engine`, `no-time`, `no-memory`, `stopped`, `not-a-database`, `too-many` |
| `change` | Change a SQL Database | write | agent, mcp | `not-found`, `not-a-table`, `old-excel`, `unreadable`, `too-large`, `not-made`, `no-engine`, `no-time`, `no-memory`, `stopped`, `not-a-database`, `no-table`, `name-taken`, `too-many` |
| `open` | Query with SQL | read |  | `not-found`, `not-a-table`, `old-excel`, `not-a-database` |

**View types**

`org.statewalker.sql-tables/query`, `org.statewalker.sql-tables/query-result`

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.sql-tables/engine` | workspace | any |  |
| `org.statewalker.sql-tables/sites` | workspace | any |  |
| `org.statewalker.sql-tables/answers` | workspace | any |  |
| `system.files/moves` | workspace | any |  |
| `system.files/moves` | workspace | any |  |
| `org.statewalker.sql-tables/editor` | resource | ..database.json | `editor` |
| `system.files/file-actions` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |
| `org.statewalker.assistant/plugin` | workspace | any |  |

**Halves**

- Server part (its fragment instance): `open`, `put`, `forget`, `tables`, `query`, `save`, `stop`, `shipped`.
- Client half (`../client/client.tsx`): the components `SqlPanel`, `SqlResult`.
- Host bindings (its server part's context): `ctx.shipped`.

**Requires**

`system.l10n/api` (adapter), `runtime/views` (adapter)
<!-- provides:end -->

- **Query with SQL** (`open`) is in the menu of a `.csv`, `.tsv`, `.parquet`, `.json`, `.jsonl`, `.arrow`, `.feather` or `.xlsx` file, of a database and of a `.sql` file. The view, one per member and file, shows the tables with their columns beside the editor, and at most 10,000 rows of an answer. It is asked in the page, in a worker, up to 1 GB of files together; when one changes it is read again. **Chart** draws the rows along their first column. **Save As…** writes all rows of the answer that is shown as a CSV or Parquet file beside the view's file, or the whole text as a `.sql` file.
- **Several queries in one text**, with a `;` after each. Ctrl+Enter runs the query the cursor is in, or the selected text alone. **Run** does the same while the cursor is in the editor; without a cursor there and with nothing selected it is **Run All**.
  - The query at the cursor has a bar beside it. Its comments are the ones above it: with the cursor in one of them, that query runs. In the empty lines after a query, the one before them does. Comments around a query are not sent.
  - The queries of **Run All** run one after the other, and each has a tab with its rows. One that fails says so in its tab, with its line in the whole text, and the next ones run all the same, as a query only reads. **Stop** ends the one that runs and those after it.
  - When the view opens, the query at the cursor runs, the first one at the beginning. When a file changes, what was run last runs again.
  - This is modelled on the SQL editor of [Duck-UI](https://github.com/caioricciuti/duck-ui) by Caio Ricciuti (MIT License).
- `query` answers `{ columns, rows, more, took }`, each row a list of values in the order of the columns: 100 rows unless `rows` says otherwise, at most 1,000, and 250,000 characters. It runs on the host for 20 s unless `seconds` says otherwise, at most 120. `tables` tells the tables, their columns and how many rows they have. `stop` ends the caller's own queries.
- **Values for a query's names** (`params`): `$room` in the SQL is `params.room`, a text, a number, true or false, or null. The engine binds it; it is never joined to the SQL. A date is given as a text and compared with `$day::date`.
- `databases` finds what can be asked: the databases with their tables, and the data files in none, of every project or `under` a folder, as the caller may read them.
- **Agents** are told of a skill, `sql`: find the files, look at their columns, ask, and show the query with the answer (`src/guide.ts`). What `query` answered is drawn with its query, its files and its rows wherever a call of it is shown: a call in a chat, a `view` block of an answer or of a page. An agent held to some files (`withinFiles`, a chat that rests on a collection) asks those alone: another one is not found, and a database's table of it says so.
- **A project's script** asks with `call("org.statewalker.sql-tables/query", { files, sql })` once an administrator granted its project the command, also when a schedule runs it. It names the files by their whole URIs, and reads them as the runtime: its grant decides, no member's rights.
- **Several files are one database.** Select them and choose **New SQL Database from These Files**, or add one under the tables of a view: that makes a file `<name>.database.json`, which opens in the view. It names each table, its file as `<project>/<path>`, and for an Excel file the tab and, where they are given, the cells:

  ```json
  { "tables": {
    "sales": { "file": "notes/data/sales.csv" },
    "costs": { "file": "notes/docs/budget.xlsx", "tab": "Budget 2026", "cells": "A3:F120" }
  } }
  ```

  `make` makes one and `change` adds, renames and removes its tables; so do the table's menu and **Add a File…** in the view. When files or folders move, the databases that name them, and that the mover may write, are corrected. A file that is not there, or that may not be read, is a table that says so (`problem`); the others are asked all the same.
- **A `.sql` file asks the database of its folder**: the first `.database.json` there by its name, else the data files beside it, `.json` files aside, as those are most often something else. In the view its text is saved with **Save** or Ctrl+S. For a command it is one of the `files`, and its text is the query when `sql` is absent.
- **The data a script makes is a table** as a file is (`org.statewalker.scripts`): add `data/weather.json.ts` to a database, or choose **Query with SQL** on it, and its data is the table `weather`. In a database's file it is named by the script: `"weather": { "file": "notes/data/weather.json.ts" }`.
  - The view and `tables` say when it was made (`made`), and **Make Again** runs the script once more. When a file that the script read changes, or its code, the open view has it made again; a command does when it is asked next.
  - Only a person's question runs a script. An agent, a schedule or another script gets the data as it was made last, with `old: true` where it would be another one now; `org.statewalker.scripts/run` makes it anew. The time the script takes is not counted in the query's `seconds`.
  - A script that failed leaves the data before it, and says why (`failed`). With no data at all its table says so (`problem`: `not-made: …`), and the others are asked all the same.
  - Who may not read the script or its project gets nothing of its data. On a host that runs no scripts there is none.
- **The notebooks of a project ask the same tables** in their `sql` cells ([`org.statewalker.build-notebooks`](../org.statewalker.build-notebooks)), in the page or once, as the site is built. The adapter `sites` (`SqlSites`) is for a builder of sites: which files are tables, what a database names, a query over files the builder gives, and the engine as files of the site. The data that scripts make is not among a notebook's tables yet: its loaders read it.
- **Another fragment shows answers in its own way** through the adapter `answers` (`SqlAnswers`), as maps do their layers. `question(file)` says what a data file or a `.sql` file asks: its query, the names it leaves open, the files it reads, and a stamp that is another one when any of them changed. `tables` and `answer` ask it. The question is the same for everybody, so its answer may be kept for all, and who may not read each of its files is refused (`not-yours`). Of an Excel file all tabs count as read, of the other files beside a `.sql` file those whose table it names.
- `save` writes all rows of a query into a `.csv` or `.parquet` file, at most 30 MB, with the caller's right to write there; it replaces a file only when told to (`replace`).
- **A file is one table**, named as the file without its extension. **An Excel file has one for each tab**, named as the tab. A name that is taken gets a number: `cities 2`.
- **The table of a tab is found** below a title, a date or a note. Where it is not, its cells are given: `ranges: { "Costs": "A3:F120" }`, or beside **Cells** in the view. A column that holds values of several kinds is read as texts (`asText` names it), the others by their kind. A formula saved without its result, by a program that does not calculate, reads as `NULL`, and the table tells how many there are (`unsaved`).
- **A query only reads, and only its files.** They are read with the caller's rights first; the engine then has their bytes and nothing else: no address, no other file, no extension to load, and one statement that reads: `select`, `from`, `with`, `describe`, `summarize`, `pivot` and the like, with `explain` before it or not.
- **A query ends between two of its steps.** One expression over one enormous value (a pattern sought in a text of 40 MB, say) is a single step: until it is done neither the limit nor `stop` ends it, and on the host others wait. In the page, **Stop** ends it all the same.
- Whole numbers and decimals that a JavaScript number would round are answered as their digits, dates and times as text (`2026-12-31`, `2026-12-31 10:20:30`).
- Arrow files are read with their columns plain or compressed (LZ4, as pandas writes Feather, or Zstandard), up to 400 MB once out. The first version of Feather is refused.
- Old Excel files (`.xls`) and protected ones are refused, with what to do instead.

## Requires

- `@statewalker/system.files`: the files' content with the caller's rights (`FileContent`), the menu of a file (`FileActions`), what moved (`FileMoves`), and the page's code editor.
- `@statewalker/fragment.scripts` (`MadeData`), where the application has it: the data that scripts make.
- `@statewalker/fragment.assistant`: `AgentPlugin`, which gives agents the skill where the application has an assistant.
- `@statewalker/system.l10n` (`L10n`) for its texts, the runtime's `Views` for its view, and `@statewalker/system.workbench` for its help page (`HelpSource`).
- **DuckDB on the host**, which the application's entry gives. Without it the view works all the same, and the commands say `no-engine`:

  ```ts
  import { fetchDuckDb, useDuckDb } from "@statewalker/fragment.sql-tables/engine";

  // in a tab: the page's build copies DuckDB's files beside its own (`vendor` of `appBuilder`)
  useDuckDb(fetchDuckDb((file) => new URL(`./duckdb/${file}`, self.location.href)));
  ```

  A Worker (`entry-workerd.ts`) takes `workerdDuckDb` from `@statewalker/fragment.sql-tables/workerd`, a runtime in a Node process `nodeDuckDb` from `@statewalker/fragment.sql-tables/node`. The package's own hosts are examples: [`tests/hosts/src/hosts/`](tests/hosts/src/hosts). A fragment installed while the application runs has a Worker of its own, which gets no engine from the entry: the commands say `no-engine` there too.
- **Its files for sites**, which the application ships (`shipped/org.statewalker.sql-tables/`, 10 MB). `shipSite` of [`scripts/site.ts`](scripts/site.ts) puts them there, called in the application's build, or by hand:

  ```sh
  node fragments/org.statewalker.sql-tables/scripts/site.ts apps/kitchen-sink
  ```

  Without them the notebooks' `sql` cells use notebook-kit's own DuckDB, from the CDN, and know nothing of the project's tables.
- **Memory.** The engine takes 17 MB when it starts, and the files' size about twice more. That passes the 128 MB a Durable Object has on Cloudflare: leave the engine out there, and people still query in the page.

**For other fragments**, beside the commands: `./page-engine` opens files in the page's engine (`OpenFiles`), for a client half that calls its `setPage` in `start`; `./sources` says which files a question is of (`sourcesOf`, `mayRead`); `./statements` parts a text into its statements, each with its place, its line and its `$names`, and says which one a cursor belongs to. [`org.statewalker.sql-pages`](../org.statewalker.sql-pages) uses all three.

## Use

```ts
const found = await app.run(ListDatabases, { under: "resource://notes" });
// { databases: [], files: ["resource://notes/sales.csv", "resource://notes/shops.xlsx"], more: false }
const { files } = found;

const { tables } = await app.run(ListTables, { files });
// [{ name: "sales", columns: [{ name: "city", type: "VARCHAR" }, …], rows: 1200 }, { name: "Shops", … }]

const { rows } = await app.run(QuerySql, {
  files,
  sql: `select country, sum(amount) as total
        from sales join "Shops" using (city) group by country order by total desc`,
});

// the same files kept together, and a query of them saved as a file
const database = await app.run(MakeDatabase, { files, name: "shops" });
await app.run(SaveAnswer, {
  files: [database.uri],
  sql: 'from sales join "Shops" using (city)',
  to: "resource://notes/joined.parquet",
});
```

## Architecture

- `src/engine/` is DuckDB with its files as tables (`database.ts`), the same code in the page's worker (`page-worker.ts`) and in the server part (`server.ts`). It finds the tables of an Excel file (`sheets.ts`) and writes values as JSON (`values.ts`).
- `client/files.ts` reads the files as the member and opens the engine over them, for the panel and for other fragments (`client/page-engine.ts`).
- `src/sources.ts` says which files and tables a question is of (a data file, a database, the folder of a `.sql` file), for the commands and for the view; `src/databases.ts` makes, changes and corrects databases; `src/find.ts` finds them. `src/engine/arrow.ts` takes the columns of an Arrow file out of their compression, which DuckDB's build does not.
- `src/site/` is what a page of a site has: `sql.js`, which is small, and `engine.js`, the worker that it starts when a cell asks. `scripts/site.ts` makes `src/generated-site/` of them, with DuckDB packed. `src/sites.ts` is the builder's side.
- `scripts/engine.ts` makes `src/generated/` from the `@duckdb/duckdb-wasm` package when this package is built: DuckDB's WebAssembly, its Parquet, Excel and JSON extensions, checked and kept as files, and its code changed so that nothing is compiled or downloaded at run time, which a Durable Object may not do.
- The server part keeps at most three databases in memory, each for a minute after its last question, and stores nothing. A question on a file that is just being read waits for it, and one more file waits until one of the three is free. A query gives the thread back ten times a second, so that its limit and `stop` work and the host answers others meanwhile.
- `client/` is the view: the panel, its editor's completion, what **Run** is to run (`aim.ts`), the tabs of several answers (`answers.tsx`), and the rows, of which only those in sight are drawn. `client/result.tsx` draws what a call of `query` answered. The file comes through the page's content route, as its member.

## Test

- `tests/commands.test.ts` (Node and inside workerd): tables and answers, two files in one query, the limits of an answer, each refusal, a query ended by its limit and by its owner, a stranger refused.
- `tests/agents.test.ts` (Node and inside workerd): what can be asked is found, an agent held to some files asks those alone, the guide's queries run.
- `tests/granted.test.ts` (inside workerd): a script refused without the grant, then asking by hand and by its schedule.
- `tests/databases.test.ts` (Node and inside workerd): a database made, asked, changed and following its files; a query kept in a file; answers saved.
- `tests/scripts.test.ts` (inside workerd): the data of scripts as tables, made again when a file changes, for a person, an agent, another script, and for who may not read it.
- `tests/engine.test.ts`: one answer from CSV, Parquet, Arrow and the page's worker; JSON; answers as files; Stop in the page; the tabs of an Excel file; every kind of value as JSON.
- `tests/server.test.ts`: a file that comes slowly is read whole, by everyone who asks for it meanwhile.
- `tests/statements.test.ts`: a text parted into statements, the one a cursor belongs to, and the names each one uses.
- `tests/sheets.test.ts`: where a table stands in a tab, and formulas without results.
- `tests/view.test.ts`, `tests/client.test.tsx`: the action on a file, the view and its texts, the panel: its tables, a query, its error, corrected cells, several queries in one text, a database's tables, a query's file, saving, the chart, completion; what a call of `query` answered.
- `tests/contract.test.ts`, `tests/l10n.test.ts`: the commands' contracts; every text in German, French and Russian.
- `node tests/hosts/run.ts workerd|cellb|bun|browser`: the same files and questions on each host, and after a restart.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`org.statewalker.assistant`](../org.statewalker.assistant), [`org.statewalker.scripts`](../org.statewalker.scripts), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.build-notebooks`](../org.statewalker.build-notebooks), [`org.statewalker.extractions`](../org.statewalker.extractions), [`org.statewalker.geo-layers`](../org.statewalker.geo-layers), [`org.statewalker.sql-pages`](../org.statewalker.sql-pages), [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
