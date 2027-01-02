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
- Notebooks ask the same tables: a `sql` cell reads those of the first `.database.json` in its folder, else the data files there, beside the editor and in the built site, and `${…}` in it is bound as a value. `sql save` asks once, when the site is built: the page has the answer alone. A site whose pages ask as they run has DuckDB itself, with no CDN: an application ships it with `shipSite` of `org.statewalker.sql-tables`.
- The data a script makes (`data/weather.json.ts` of `org.statewalker.scripts`) is a table as a file is. The view says when it was made and makes it again on demand; it is made again when the script or a file it read changes. Only a person's question runs a script: agents and schedules get what was made last.
- New fragment `org.statewalker.sql-pages`: a `.sql` file whose queries name components is a page with titles, texts, numbers, choices, charts, tables and links. A choice is bound to the queries as a value, and agents read the page too.
- Such a page takes input and changes data. `input` and `pages` give the queries `$name` values: a search as it is typed, a number, a date, the page of a long result. A `form` runs a data action, a script `<name>.action.ts` of the page's project, with what was entered; then the data that scripts make from the project's database is asked for again, and open pages show it.
- Several queries stand in one text: Ctrl+Enter runs the one at the cursor, which is marked, or the selected text; **Run All** runs each, with a tab for its rows. Modelled on the SQL editor of [Duck-UI](https://github.com/caioricciuti/duck-ui) (MIT).
