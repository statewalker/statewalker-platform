// How data files are asked, for an agent (statewalker/statewalker-root#1231): a skill, read before it
// answers from them, in this application and over MCP alike. tests/agents.test.ts runs its examples.

import type { AgentSkill } from "@statewalker/fragment.assistant/api";
import { RunScript } from "@statewalker/fragment.scripts/api";
import {
  COMMAND_ROWS,
  ListDatabases,
  ListTables,
  MAX_SECONDS,
  MakeDatabase,
  QuerySql,
  SaveAnswer,
  SECONDS,
} from "./api.js";

/** The guide's queries, of a table `sales` with the columns `city`, `amount` and `day`. */
export const EXAMPLES = [
  "select city, sum(amount) as total from sales group by city order by total desc limit 10",
  "select date_trunc('month', day) as month, sum(amount) as total from sales group by month order by month",
  "select city, amount from sales where amount > (select avg(amount) from sales)",
];

export const GUIDE = `# Data files asked in SQL

CSV, TSV, Parquet, JSON, Arrow and Excel (.xlsx) files are tables, asked with DuckDB's SQL. Never add up, count or compare rows by reading a file's text: a query is exact, and reads files that are too long to read.

1. Find: ${ListDatabases.id}, with { "under": "resource://<project>" } or nothing, lists the databases (\`.database.json\` files that name their tables) and the data files in none. Prefer a database that has the tables you need: its names are the person's.
2. Look: ${ListTables.id} with { "files": ["resource://…/shop.database.json"] } tells the tables, their columns with the types, and how many rows. Never guess a column's name. A file is a table named as the file without its extension, an Excel file has one for each tab. When you don't know how values are written ("NO" or "Norway"?), ask: \`select distinct country from sales limit 20\`.
   - \`problem\`: that table can't be read. \`asText\`: columns that hold values of several kinds, read as texts: \`try_cast(amount as double)\`. \`unsaved\`: formulas without a result, which are NULL.
   - \`made\`: a script made that data, \`at\` that time. You get what is kept: with \`old: true\` its script or a file it read changed since, so say so, or run the script (${RunScript.id}) and ask again. "It has not run yet" is mended the same way.
   - An Excel table that begins in the wrong place: give its cells, { "ranges": { "Costs": "A3:F120" } }.
3. Ask: ${QuerySql.id} with \`files\` (the same) and \`sql\`, one statement that reads. Files of one question are named together, so tables of several files are joined. It answers 100 rows unless \`rows\` says otherwise, at most ${COMMAND_ROWS}; \`more\` says that there are others. Let the query do the work: group, order and limit, instead of asking for rows and going through them. It runs ${SECONDS} s; \`seconds\` gives it up to ${MAX_SECONDS}.
4. Answer in words with the numbers, then show the query in a \`sql\` code block and name the files, so that the person can check it. Where you can show views among your words, a \`view\` block of ${QuerySql.id} with \`files\` and \`sql\` shows the query with its rows: then write neither the query nor its rows again. When a number rests on a choice (rows without a value left out, a total row of a sheet not counted), say so.

~~~sql
${EXAMPLES.join(";\n\n")}
~~~

SQL here:
- A name that is not one plain word stands in double quotes: \`"Budget 2026"\`; a text stands in single ones.
- Sheets often have rows that are no data (Total, blank ones): look at the last rows, and leave them out.
- An error tells the place and often the column that was meant: correct the query and ask again.
- A query reads these files alone. It changes nothing, and reaches no address and no other file.

Also:
- All rows as a file: ${SaveAnswer.id} with \`to\`, a .csv or .parquet file. Several files kept together, with names of their own: ${MakeDatabase.id}. A query to keep: write it into a \`.sql\` file, which asks the database of its folder; ${QuerySql.id} takes that file in \`files\`, without \`sql\`.
- From a script, also one that a schedule runs: \`await call("${QuerySql.id}", { files, sql })\` answers { columns: [{ name, type }], rows: [[…], …], more }. An administrator grants the project's scripts this command first. The files are named by their URIs, whole.
- \`no-engine\`: this host can't run queries by itself; say that the file's menu has "Query with SQL", which runs in the page.
`;

export const SKILL: AgentSkill = {
  name: "sql",
  description:
    "to answer a question from data (sums, counts, averages, the largest, comparisons, joins over CSV, Excel, Parquet, JSON or Arrow files and databases of them), with a SQL query. Read this before you compute anything from a data file.",
  text: GUIDE,
};
