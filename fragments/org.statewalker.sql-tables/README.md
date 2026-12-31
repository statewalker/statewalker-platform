# @statewalker/fragment.sql-tables

Data files asked in SQL: a CSV, TSV, Parquet or Excel file opens as tables, with an editor that completes tables, columns and functions, and the rows of each answer below it. Agents and MCP clients ask the same questions through commands, with no page open. The engine is DuckDB, as one WebAssembly build for the page and for every host.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.sql-tables/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `query` | Query Files with SQL | read | agent, mcp | `not-found`, `not-a-table`, `old-excel`, `unreadable`, `too-large`, `no-engine`, `no-time`, `no-memory`, `stopped`, `sql` |
| `tables` | Tables of Data Files | read | agent, mcp | `not-found`, `not-a-table`, `old-excel`, `unreadable`, `too-large`, `no-engine`, `no-time`, `no-memory`, `stopped` |
| `stop` | Stop SQL Queries | read | agent, mcp |  |
| `open` | Query with SQL | read |  | `not-found`, `not-a-table`, `old-excel` |

**View types**

`org.statewalker.sql-tables/query`

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.sql-tables/engine` | workspace | any |  |
| `system.files/file-actions` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |

**Halves**

- Server part (its fragment instance): `open`, `put`, `tables`, `query`, `stop`.
- Client half (`../client/client.tsx`): the components `SqlPanel`.

**Requires**

`system.l10n/api` (adapter), `runtime/views` (adapter)
<!-- provides:end -->

- **Query with SQL** (`open`) is in the menu of a `.csv`, `.tsv`, `.parquet` or `.xlsx` file. The view, one per member and file, shows the tables with their columns beside the editor, and at most 10,000 rows of an answer. **Run** or Ctrl+Enter runs the query, **Stop** ends it. It is asked in the page, in a worker, up to 1 GB a file; when the file changes it is read again.
- `query` answers `{ columns, rows, more, took }`, each row a list of values in the order of the columns: 100 rows unless `rows` says otherwise, at most 1,000, and 250,000 characters. It runs on the host for 20 s unless `seconds` says otherwise, at most 120. `tables` tells the tables, their columns and how many rows they have. `stop` ends the caller's own queries.
- **A file is one table**, named as the file without its extension. **An Excel file has one for each tab**, named as the tab. A name that is taken gets a number: `cities 2`.
- **The table of a tab is found** below a title, a date or a note. Where it is not, its cells are given: `ranges: { "Costs": "A3:F120" }`, or beside **Cells** in the view. A column that holds values of several kinds is read as texts (`asText` names it), the others by their kind. A formula saved without its result, by a program that does not calculate, reads as `NULL`, and the table tells how many there are (`unsaved`).
- **A query only reads, and only its files.** They are read with the caller's rights first; the engine then has their bytes and nothing else: no address, no other file, no extension to load, and one statement that reads: `select`, `from`, `with`, `describe`, `summarize`, `pivot` and the like, with `explain` before it or not.
- **A query ends between two of its steps.** One expression over one enormous value (a pattern sought in a text of 40 MB, say) is a single step: until it is done neither the limit nor `stop` ends it, and on the host others wait. In the page, **Stop** ends it all the same.
- Whole numbers and decimals that a JavaScript number would round are answered as their digits, dates and times as text (`2026-12-31`, `2026-12-31 10:20:30`).
- Old Excel files (`.xls`) and protected ones are refused, with what to do instead.

## Requires

- `@statewalker/system.files`: the files' content with the caller's rights (`FileContent`), the menu of a file (`FileActions`), and the page's code editor.
- `@statewalker/system.l10n` (`L10n`) for its texts, the runtime's `Views` for its view, and `@statewalker/system.workbench` for its help page (`HelpSource`).
- **DuckDB on the host**, which the application's entry gives. Without it the view works all the same, and the commands say `no-engine`:

  ```ts
  import { fetchDuckDb, useDuckDb } from "@statewalker/fragment.sql-tables/engine";

  // in a tab: the page's build copies DuckDB's files beside its own (`vendor` of `appBuilder`)
  useDuckDb(fetchDuckDb((file) => new URL(`./duckdb/${file}`, self.location.href)));
  ```

  A Worker (`entry-workerd.ts`) takes `workerdDuckDb` from `@statewalker/fragment.sql-tables/workerd`, a runtime in a Node process `nodeDuckDb` from `@statewalker/fragment.sql-tables/node`. The package's own hosts are examples: [`tests/hosts/src/hosts/`](tests/hosts/src/hosts). A fragment installed while the application runs has a Worker of its own, which gets no engine from the entry: the commands say `no-engine` there too.
- **Memory.** The engine takes 17 MB when it starts, and the files' size about twice more. That passes the 128 MB a Durable Object has on Cloudflare: leave the engine out there, and people still query in the page.

## Use

```ts
const files = ["resource://notes/sales.csv", "resource://notes/shops.xlsx"];

const { tables } = await app.run(ListTables, { files });
// [{ name: "sales", columns: [{ name: "city", type: "VARCHAR" }, …], rows: 1200 }, { name: "Shops", … }]

const { rows } = await app.run(QuerySql, {
  files,
  sql: `select country, sum(amount) as total
        from sales join "Shops" using (city) group by country order by total desc`,
});
```

## Architecture

- `src/engine/` is DuckDB with its files as tables (`database.ts`), the same code in the page's worker (`page-worker.ts`) and in the server part (`server.ts`). It finds the tables of an Excel file (`sheets.ts`) and writes values as JSON (`values.ts`).
- `scripts/engine.ts` makes `src/generated/` from the `@duckdb/duckdb-wasm` package when this package is built: DuckDB's WebAssembly, its Parquet, Excel and JSON extensions, checked and kept as files, and its code changed so that nothing is compiled or downloaded at run time, which a Durable Object may not do.
- The server part keeps at most three databases in memory, each for a minute after its last question, and stores nothing. A question on a file that is just being read waits for it, and one more file waits until one of the three is free. A query gives the thread back ten times a second, so that its limit and `stop` work and the host answers others meanwhile.
- `client/` is the view: the panel, its editor's completion, and the rows, of which only those in sight are drawn. The file comes through the page's content route, as its member.

## Test

- `tests/commands.test.ts` (Node and inside workerd): tables and answers, two files in one query, the limits of an answer, each refusal, a query ended by its limit and by its owner, a stranger refused.
- `tests/engine.test.ts`: one answer from CSV, from Parquet and from the page's worker; Stop in the page; the tabs of an Excel file; every kind of value as JSON.
- `tests/server.test.ts`: a file that comes slowly is read whole, by everyone who asks for it meanwhile.
- `tests/sheets.test.ts`: where a table stands in a tab, and formulas without results.
- `tests/view.test.ts`, `tests/client.test.tsx`: the action on a file, the view and its texts, the panel: its tables, a query, its error, corrected cells, completion.
- `tests/contract.test.ts`, `tests/l10n.test.ts`: the commands' contracts; every text in German, French and Russian.
- `node tests/hosts/run.ts workerd|cellb|bun|browser`: the same files and questions on each host, and after a restart.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
