---
"@statewalker/system.files": minor
"@statewalker/core.shell.browser": minor
---

Data files asked in SQL.

- New fragment `org.statewalker.sql-tables`: **Query with SQL** in the menu of a CSV, TSV, Parquet, JSON, Arrow or Excel (.xlsx) file opens it as tables, with an editor that completes tables, columns and functions, and the rows below. Agents and MCP clients have the same by the commands `query`, `tables`, `save` and `stop`, with no page open.
- Several files make one database: a `.database.json` file that names each table and its file, made from a selection of files or with **Add a File…**, changed in the view or by the commands `make` and `change`, and corrected when its files move. A `.sql` file opens with its text and asks the database of its folder. The rows of an answer are a table or a chart, and are saved as CSV or Parquet.
- The engine is DuckDB as one WebAssembly build, in the page and in the fragment's Durable Object on Node, workerd and CellB. The host's entry gives it: `useDuckDb` of `@statewalker/fragment.sql-tables/engine`, with `workerdDuckDb`, `nodeDuckDb` or `fetchDuckDb`.
- The code editor of `@statewalker/system.files` colours `.sql` files.
- `@statewalker/core.shell.browser` exports `Chart`. A page whose server runs in its own tab hears that a file it wrote whole was saved: until now it waited for ever, a Word document's Save too.
