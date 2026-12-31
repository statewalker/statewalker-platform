// What the help says of SQL. English here; the other languages are the sidecar's, under `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { OpenSql } from "./api.js";

export const sqlHelp: HelpContribution = {
  topics: [
    {
      id: "sql",
      group: "files",
      title: "Data files asked in SQL",
      text: `**Query with SQL** in the menu of a CSV, TSV, Parquet or Excel (.xlsx) file opens it as tables. A file is one table, named as the file; an Excel file has one for each of its tabs, named as the tab.

Beside the editor are the tables with their columns. Write a query and press **Run** or Ctrl+Enter; the editor completes tables, columns and functions as you type, and with Ctrl+Space. A name of several words stands in double quotes: \`select * from "Budget 2026"\`. The SQL is DuckDB's.

The rows are below, 10,000 of them at the most: the line over them says when there are more. **Stop** ends a query that takes too long.

When a tab has a title or notes above its table, the table is found by itself. If it is not found right, write its cells beside **Cells** under the tab's name, for example A3:F120.

A query only reads, and only this file: it can't change it, nor reach another file or an address.

Old Excel files (.xls) and protected ones are not read: save them in Excel as .xlsx, without a password.`,
      keywords: ["sql", "duckdb", "query", "table", "csv", "parquet", "excel", "sheet", "join"],
      commands: [OpenSql.id],
      order: 82,
    },
  ],
};
