// The public contract of the SQL fragment: data files as tables, asked in SQL.

import { declare, type Infer, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.sql-tables";
const { command, adapter, key } = declare(ID);

/** The component of the view, drawn by the client half. */
export const SQL_PANEL = "SqlPanel";
export const SQL_TYPE = key("query");

/** The most rows an answer has, in the page and of a command. */
export const MAX_ROWS = 10_000;
export const COMMAND_ROWS = 1000;
/** The most characters an answer of a command takes, as JSON. */
export const MAX_ANSWER = 250_000;
/** The most bytes of files a command reads, and the page. */
export const MAX_BYTES = 200_000_000;
export const PAGE_BYTES = 1_000_000_000;
/** The seconds a command's query runs, when it does not say, and at the most. */
export const SECONDS = 20;
export const MAX_SECONDS = 120;
export const MAX_FILES = 10;

const Files = s.array(s.string(), {
  minItems: 1,
  maxItems: MAX_FILES,
  description:
    "The files' resource URIs (resource://…/sales.csv): .csv, .tsv, .parquet or .xlsx. Each is a table named as the file without its extension, or, for .xlsx, one table per tab named as the tab",
});
const Ranges = s.optional(
  s.describe(
    s.record(s.string({ pattern: /^\$?[A-Za-z]{1,3}\$?\d+:\$?[A-Za-z]{1,3}\$?\d+$/ })),
    'For Excel tabs whose table was not found right: its cells by the tab\'s name, { "Costs": "A3:F120" }',
  ),
);
const Column = s.object({ name: s.string(), type: s.string() });
const TableSchema = s.object({
  name: s.string(),
  columns: s.array(Column),
  rows: s.integer(),
  sheet: s.optional(s.string()),
  range: s.optional(s.string()),
  asText: s.optional(
    s.array(s.string(), {
      description: "Its columns read as texts, as they hold values of several kinds",
    }),
  ),
  unsaved: s.optional(
    s.integer({
      description:
        "Its formulas saved without their results, by a program that does not calculate: NULL here",
    }),
  ),
  problem: s.optional(s.string()),
});
export type TableInfo = Infer<typeof TableSchema>;

const AnswerSchema = s.object({
  columns: s.array(Column),
  rows: s.array(s.array(s.json<unknown>({}))),
  more: s.boolean(),
  took: s.integer(),
});
export type SqlAnswer = Infer<typeof AnswerSchema>;

/** What reading the files is refused with. */
const reading = {
  "not-found": s.object({ file: s.string() }, { description: "There is no file {file}" }),
  "not-a-table": s.object(
    { file: s.string() },
    { description: "{file} is no table: .csv, .tsv, .parquet and .xlsx files are" },
  ),
  "old-excel": s.object(
    { file: s.string() },
    {
      description:
        "{file} is an old Excel file (.xls) or a protected one: save it in Excel as .xlsx, without a password",
    },
  ),
  unreadable: s.object(
    { reason: s.string() },
    { description: "The file can't be read as a table: {reason}" },
  ),
  "too-large": s.object(
    { megabytes: s.integer() },
    { description: "Too large: the files of a query have at most {megabytes} MB together" },
  ),
  "no-engine": s.object(
    {},
    {
      description:
        "This host has no SQL engine (DuckDB): open the file with “Query with SQL”, which runs in the page",
    },
  ),
  "no-time": s.object(
    { seconds: s.integer() },
    { description: "It took more than {seconds} s and was ended" },
  ),
  "no-memory": s.object({}, { description: "It needs more memory than a query may take" }),
  stopped: s.object({}, { description: "It was stopped" }),
};

/** Asks files in SQL, as the caller may read them; on the host's own engine, with no page open. */
export const QuerySql = command("query", {
  title: "Query Files with SQL",
  description:
    "Runs a SQL query (DuckDB's SQL) over data files as tables: CSV, TSV, Parquet, Excel tabs. It reads those files alone and changes nothing. Ask for the tables first to know their columns.",
  categories: ["Files"],
  keywords: ["sql", "duckdb", "csv", "parquet", "excel", "table", "query", "join"],
  access: "read",
  expose: ["agent", "mcp"],
  input: s.strict({
    files: Files,
    sql: s.string({
      minLength: 1,
      maxLength: 100_000,
      description:
        'One statement in DuckDB\'s SQL: select city, sum(amount) from sales group by city. A table or column named otherwise than one word stands in double quotes: "Budget 2026"',
    }),
    ranges: Ranges,
    rows: s.optional(
      s.integer({
        minimum: 1,
        maximum: COMMAND_ROWS,
        description: `The most rows answered, 100 when absent, at most ${COMMAND_ROWS}; \`more\` tells that there are others`,
      }),
    ),
    seconds: s.optional(
      s.integer({
        minimum: 1,
        maximum: MAX_SECONDS,
        description: `The longest it runs, ${SECONDS} s when absent`,
      }),
    ),
  }),
  output: AnswerSchema,
  errors: {
    ...reading,
    sql: s.object({ message: s.string() }, { description: "{message}" }),
  },
});

/** The tables of files: their columns and how many rows they have. */
export const ListTables = command("tables", {
  title: "Tables of Data Files",
  description:
    "The tables that data files are for SQL (org.statewalker.sql-tables/query): their names, their columns with the types, how many rows, and for an Excel tab the cells read.",
  categories: ["Files"],
  keywords: ["sql", "columns", "schema", "csv", "parquet", "excel", "sheets"],
  access: "read",
  expose: ["agent", "mcp"],
  input: s.strict({ files: Files, ranges: Ranges }),
  output: s.object({ tables: s.array(TableSchema) }),
  errors: reading,
});

/** Ends the caller's queries that run on the host. */
export const StopQueries = command("stop", {
  title: "Stop SQL Queries",
  description:
    "Ends the queries you have running on the server (org.statewalker.sql-tables/query).",
  access: "read",
  expose: ["agent", "mcp"],
  input: {},
  output: s.object({ stopped: s.integer() }),
});

/** Opens a data file as tables, with an editor for SQL and the rows it answers. */
export const OpenSql = command("open", {
  title: "Query with SQL",
  description: "Opens a CSV, TSV, Parquet or Excel file as tables, asked in SQL.",
  categories: ["Files"],
  keywords: ["sql", "duckdb", "csv", "parquet", "excel", "table", "query"],
  access: "read",
  input: s.strict({ file: s.string({ description: "The file's resource URI" }) }),
  output: s.object({ surfaceId: s.string() }),
  errors: {
    "not-found": reading["not-found"],
    "not-a-table": reading["not-a-table"],
    "old-excel": reading["old-excel"],
  },
});

/** Files of a query, as the server part is told of them: it gets their bytes only when asked. */
export interface EngineFile {
  name: string;
  size: number;
  ranges?: Record<string, string>;
}
export type EngineProblem = { problem: string; message: string };

/** The engine, in the fragment's server part. The fragment's own: whoever may read a file asks the
 * commands, which check it. */
export interface SqlEngineApi {
  /** The database of `key`, whose files' content it names. `missing`: its files are to be `put` by
   * this caller, with the number answered; others who ask for it wait until they are there. */
  open(key: string, files: EngineFile[]): Promise<"ready" | "none" | { missing: number }>;
  /** The next bytes of a file; "gone" where they are not waited for any more. */
  put(key: string, load: number, file: number, bytes: Uint8Array): Promise<"gone" | "kept">;
  /** Its files can't be read: whoever waits for them tries itself. */
  forget(key: string, load: number): Promise<void>;
  tables(key: string, owner: string): Promise<{ tables: TableInfo[] } | EngineProblem | "gone">;
  query(
    key: string,
    owner: string,
    sql: string,
    limits: { rows: number; size: number; time: number },
  ): Promise<SqlAnswer | EngineProblem | "gone">;
  stop(owner: string): Promise<number>;
}
export const SqlEngine = adapter<SqlEngineApi>("engine");
