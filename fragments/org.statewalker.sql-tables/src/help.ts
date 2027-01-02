// What the help says of SQL. English here; the other languages are the sidecar's, under `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { MakeDatabase, OpenSql } from "./api.js";

export const sqlHelp: HelpContribution = {
  topics: [
    {
      id: "sql",
      group: "files",
      title: "Data files asked in SQL",
      text: `**Query with SQL** in the menu of a CSV, TSV, Parquet, JSON, Arrow or Excel (.xlsx) file opens it as tables. A file is one table, named as the file; an Excel file has one for each of its tabs, named as the tab.

Beside the editor are the tables with their columns. Write a query and press **Run** or Ctrl+Enter; the editor completes tables, columns and functions as you type, and with Ctrl+Space. A name of several words stands in double quotes: \`select * from "Budget 2026"\`. The SQL is DuckDB's.

**Several queries** stand in one text with a semicolon after each. Ctrl+Enter runs the query at the cursor, which has a bar beside it, or only the text that is selected. **Run** does the same while the cursor is in the editor; otherwise it is **Run All**, and runs them one after the other, each with a tab for its rows. Comments are left out.

**Several files** are asked together: select them and choose **New SQL Database from These Files**, or use **Add a File…** under the tables. The database is a small file that names its tables: a table's menu renames it or removes it. The files stay where they are; when they change, the tables do, and a file that moves keeps its tables.

**A script's data** is a table as a file is: \`data/weather.json.ts\` is the table “weather”. The view says when it was made, and **Make Again** runs the script once more. When the script, or a file that it read, changes, the data is made again by itself.

The rows are below, 10,000 of them at the most: the line over them says when there are more. **Stop** ends a query that takes too long. **Chart** draws the rows along their first column. **Save As…** writes all the rows of the answer that is shown as a CSV or Parquet file, or the whole text as a .sql file. A .sql file opens with **Query with SQL** too, and asks the database of its folder, else the data files beside it.

When a tab has a title or notes above its table, the table is found by itself. If it is not found right, write its cells beside **Cells** under the tab's name, for example A3:F120.

**The assistant** asks them too. Ask it in your own words, “Which city sold the most in March?”: it finds the files, answers, and shows the query with its rows, so that you can check it. A conversation about chosen documents asks those files only. A project's scripts can ask as well, also on a schedule, once an administrator grants them the command “Query Files with SQL”.

A query only reads, and only these files: it can't change them, nor reach another file or an address.

Old Excel files (.xls) and protected ones are not read: save them in Excel as .xlsx, without a password.`,
      keywords: [
        "sql",
        "duckdb",
        "query",
        "table",
        "csv",
        "parquet",
        "excel",
        "json",
        "arrow",
        "sheet",
        "join",
        "script",
        "database",
        "assistant",
      ],
      commands: [OpenSql.id, MakeDatabase.id],
      order: 82,
    },
  ],
};
