---
"@statewalker/system.files": minor
---

Data files asked in SQL.

- New fragment `org.statewalker.sql-tables`: **Query with SQL** in the menu of a CSV, TSV, Parquet or Excel (.xlsx) file opens it as tables, with an editor that completes tables, columns and functions, and the rows below. Agents and MCP clients have the same by the commands `query`, `tables` and `stop`, with no page open.
- The engine is DuckDB as one WebAssembly build, in the page and in the fragment's Durable Object on Node, workerd and CellB. The host's entry gives it: `useDuckDb` of `@statewalker/fragment.sql-tables/engine`, with `workerdDuckDb`, `nodeDuckDb` or `fetchDuckDb`.
- The code editor of `@statewalker/system.files` colours `.sql` files.
