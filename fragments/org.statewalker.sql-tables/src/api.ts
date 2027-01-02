// The public contract of the SQL fragment: data files as tables, asked in SQL.

import type { Failed } from "@statewalker/core.sdk";
import { declare, type Infer, s } from "@statewalker/core.sdk/schema";
import { AGENT_ASKED } from "@statewalker/system.workbench/api";

export const ID = "org.statewalker.sql-tables";
const { command, adapter, key } = declare(ID);

/** The component of the view, drawn by the client half. */
export const SQL_PANEL = "SqlPanel";
export const SQL_TYPE = key("query");
/** The component of what a query answered, wherever a call of it shows its answer. */
export const SQL_RESULT = "SqlResult";

/** The most rows an answer has, in the page and of a command. */
export const MAX_ROWS = 10_000;
export const COMMAND_ROWS = 1000;
/** The most characters an answer of a command takes, as JSON. */
export const MAX_ANSWER = 250_000;
/** The most bytes of files a command reads; the page reads more (`PAGE_BYTES` of engine/kinds.ts). */
export const MAX_BYTES = 200_000_000;
/** The seconds a command's query runs, when it does not say, and at the most. */
export const SECONDS = 20;
export const MAX_SECONDS = 120;
/** The most files a question names, and the most tables a database's file has. */
export const MAX_FILES = 10;
export const MAX_TABLES = 50;
/** The most databases that are listed, and the most files beside them. */
export const MAX_DATABASES = 50;
export const MAX_LISTED = 200;
/** The most bytes of an answer that a command saves as a file. */
export const MAX_SAVED = 30_000_000;

const Files = s.array(s.string(), {
  minItems: 1,
  maxItems: MAX_FILES,
  description:
    "The files' resource URIs (resource://…/sales.csv): .csv, .tsv, .parquet, .json, .jsonl, .arrow, .feather or .xlsx. Each is a table named as the file without its extension, or, for .xlsx, one table per tab named as the tab. Or a script named after the data file it makes (data/weather.json.ts, of org.statewalker.scripts): its data, as that file. Or a database of several files (.database.json), or a query kept in a file (.sql), which asks the database of its folder, else the folder's data files",
});
const Ranges = s.optional(
  s.describe(
    s.record(s.string({ pattern: /^\$?[A-Za-z]{1,3}\$?\d+:\$?[A-Za-z]{1,3}\$?\d+$/ })),
    'For Excel tabs whose table was not found right: its cells by the tab\'s name, { "Costs": "A3:F120" }',
  ),
);
const Made = {
  at: s.number({ description: "When a script made the data (ms since 1970)" }),
  old: s.boolean({
    description:
      "Whether the script, or a file it is made of, changed since. A person's question makes it anew; an agent runs the script (org.statewalker.scripts/run)",
  }),
  failed: s.optional(
    s.string({ description: "Why the script failed since: this is the data before" }),
  ),
};
/** How the problem of a table begins whose script did not make its data; why follows. */
export const NOT_MADE = "not-made: ";
const MadeSchema = s.object(Made);
export type MadeInfo = Infer<typeof MadeSchema>;
const Column = s.object({ name: s.string(), type: s.string() });
const TableSchema = s.object({
  name: s.string(),
  file: s.optional(s.string({ description: "The URI of the file it is of" })),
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
  made: s.optional(MadeSchema),
});
export type TableInfo = Infer<typeof TableSchema>;

const AnswerSchema = s.object({
  columns: s.array(Column),
  rows: s.array(s.array(s.json<unknown>({}))),
  more: s.boolean(),
  took: s.integer(),
  made: s.optional(
    s.array(s.object({ file: s.string({ description: "The script" }), ...Made }), {
      description: "Of the files that are data made by scripts: how old it is",
    }),
  ),
  sql: s.optional(s.string({ description: "The query, when a .sql file held it" })),
});
export type SqlAnswer = Infer<typeof AnswerSchema>;

/** What reading the files is refused with. */
const reading = {
  "not-found": s.object({ file: s.string() }, { description: "There is no file {file}" }),
  "not-a-table": s.object(
    { file: s.string() },
    {
      description:
        "{file} is no table: .csv, .tsv, .parquet, .json, .jsonl, .arrow, .feather and .xlsx files are",
    },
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
  "not-made": s.object(
    { file: s.string(), reason: s.string() },
    { description: "The script {file} did not make its data: {reason}" },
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
  "not-a-database": s.object(
    { file: s.string(), reason: s.string() },
    { description: "{file} is no database of files: {reason}" },
  ),
};
const asking = {
  ...reading,
  sql: s.object({ message: s.string() }, { description: "{message}" }),
  "no-query": s.object(
    {},
    { description: "There is no query: give it as sql, or name the .sql file that holds it" },
  ),
};
const Sql = s.optional(
  s.string({
    minLength: 1,
    maxLength: 100_000,
    description:
      'One statement in DuckDB\'s SQL: select city, sum(amount) from sales group by city. A table or column named otherwise than one word stands in double quotes: "Budget 2026". When absent, the text of the .sql file among the files',
  }),
);
const Params = s.optional(
  s.describe(
    s.record(s.nullable(s.union([s.string(), s.number(), s.boolean()]))),
    'Values for the names a query leaves open, { "room": "Kitchen" } for: where room = $room',
  ),
);
const Seconds = s.optional(
  s.integer({
    minimum: 1,
    maximum: MAX_SECONDS,
    description: `The longest it runs, ${SECONDS} s when absent`,
  }),
);

/** Asks files in SQL, as the caller may read them; on the host's own engine, with no page open. */
export const QuerySql = command("query", {
  title: "Query Files with SQL",
  description:
    "Runs a SQL query (DuckDB's SQL) over data files as tables: CSV, TSV, Parquet, JSON, Arrow, Excel tabs, several together. It reads those files alone and changes nothing. org.statewalker.sql-tables/databases finds the files, org.statewalker.sql-tables/tables tells their columns.",
  categories: ["Files"],
  tags: ["tables.read"],
  keywords: [
    "sql",
    "duckdb",
    "csv",
    "parquet",
    "excel",
    "table",
    "query",
    "join",
    "sum",
    "average",
  ],
  access: "read",
  embed: "at-once",
  expose: ["agent", "mcp"],
  input: s.strict({
    files: Files,
    sql: Sql,
    params: Params,
    ranges: Ranges,
    rows: s.optional(
      s.integer({
        minimum: 1,
        maximum: COMMAND_ROWS,
        description: `The most rows answered, 100 when absent, at most ${COMMAND_ROWS}; \`more\` tells that there are others`,
      }),
    ),
    seconds: Seconds,
  }),
  output: AnswerSchema,
  errors: asking,
});

/** Writes all rows of a query as a file. */
export const SaveAnswer = command("save", {
  title: "Save a SQL Answer as a File",
  description:
    "Runs a SQL query (DuckDB's SQL) over data files, as org.statewalker.sql-tables/query does, and writes all its rows into a CSV or Parquet file.",
  categories: ["Files"],
  tags: ["tables.write"],
  keywords: ["sql", "export", "csv", "parquet", "convert", "answer", "result"],
  access: "write",
  expose: ["agent", "mcp"],
  input: s.strict({
    files: Files,
    sql: Sql,
    ranges: Ranges,
    to: s.string({ description: "The file's resource URI, which ends with .csv or .parquet" }),
    replace: s.optional(
      s.boolean({ description: "Whether it replaces a file that is there; refused when absent" }),
    ),
    seconds: Seconds,
  }),
  output: s.object({ uri: s.string(), size: s.integer() }),
  errors: {
    ...asking,
    ...AGENT_ASKED,
    "not-saved-so": s.object(
      { file: s.string() },
      { description: "{file} is neither .csv nor .parquet, the files an answer is saved as" },
    ),
    exists: s.object({ file: s.string() }, { description: "There is a file {file} already" }),
    "answer-large": s.object(
      { megabytes: s.integer() },
      { description: "Too large: a saved answer has at most {megabytes} MB" },
    ),
  },
});

const DatabaseOut = s.object({
  uri: s.string(),
  tables: s.array(s.string(), { description: "The names of its tables" }),
});
const TooMany = s.object(
  { most: s.integer() },
  { description: "A database has at most {most} tables" },
);
/** Makes a database of files: a file of its own, which names them. */
export const MakeDatabase = command("make", {
  title: "New SQL Database from Files",
  description:
    "Makes a database of data files, asked together in SQL: a small file (.database.json) that names each table and the file it is of. The files stay where they are, and their changes show in the tables.",
  categories: ["Files"],
  tags: ["tables.write"],
  keywords: ["sql", "database", "tables", "join", "csv", "excel", "parquet"],
  access: "write",
  expose: ["agent", "mcp"],
  input: s.strict({
    files: s.array(s.string(), {
      minItems: 1,
      maxItems: MAX_TABLES,
      description: "The data files' resource URIs; every tab of an Excel file is a table",
    }),
    name: s.optional(
      s.string({ maxLength: 80, description: "Its name; the first file's folder when absent" }),
    ),
    folder: s.optional(
      s.string({ description: "The folder's URI it is made in; the first file's when absent" }),
    ),
    open: s.optional(s.boolean({ description: "Whether it is opened too" })),
  }),
  output: DatabaseOut,
  errors: { ...reading, "too-many": TooMany },
});

/** Changes which tables a database has, and their names. */
export const ChangeDatabase = command("change", {
  title: "Change a SQL Database",
  description:
    "Adds files as tables to a database of data files (.database.json), renames or removes its tables, or corrects the cells of an Excel tab's table. No data file is changed.",
  categories: ["Files"],
  tags: ["tables.write"],
  keywords: ["sql", "database", "tables", "add", "rename", "remove"],
  access: "write",
  expose: ["agent", "mcp"],
  input: s.strict({
    database: s.string({ description: "The database's resource URI (.database.json)" }),
    add: s.optional(s.array(s.string(), { maxItems: MAX_TABLES, description: "Data files' URIs" })),
    remove: s.optional(s.array(s.string(), { description: "The names of tables" })),
    rename: s.optional(
      s.describe(
        s.record(s.string({ minLength: 1, maxLength: 200 })),
        'New names by the old, { "Sheet1": "costs" }',
      ),
    ),
    cells: s.optional(
      s.describe(
        s.record(s.string({ pattern: /^(\$?[A-Za-z]{1,3}\$?\d+:\$?[A-Za-z]{1,3}\$?\d+)?$/ })),
        'The cells of tables of Excel tabs, { "costs": "A3:F120" }; "" to have them found',
      ),
    ),
  }),
  output: DatabaseOut,
  errors: {
    ...reading,
    "no-table": s.object(
      { table: s.string() },
      { description: "The database has no table {table}" },
    ),
    "name-taken": s.object(
      { table: s.string() },
      { description: "The database has a table {table} already" },
    ),
    "too-many": TooMany,
  },
});

/** The databases of the projects, and the data files that are in none. */
export const ListDatabases = command("databases", {
  title: "Databases and Data Files",
  description:
    "Finds what can be asked in SQL (org.statewalker.sql-tables/query): the databases of files (.database.json) with their tables, and the data files that are in none of them (CSV, TSV, Parquet, JSON lines, Arrow, Excel).",
  categories: ["Files"],
  tags: ["tables.read"],
  keywords: ["sql", "find", "database", "tables", "data", "csv", "excel", "parquet", "schema"],
  access: "read",
  expose: ["agent", "mcp"],
  input: s.strict({
    under: s.optional(
      s.string({
        pattern: /^resource:\/\/[^/]+/,
        description:
          "A project's or a folder's resource URI, to look there only; everywhere when absent",
      }),
    ),
  }),
  output: s.object({
    databases: s.array(
      s.object({
        uri: s.string({
          description: "What org.statewalker.sql-tables/query takes among its files",
        }),
        tables: s.array(
          s.object({
            name: s.string(),
            file: s.nullable(s.string(), {
              description: "The URI of the file it is of; null when you may not read that file",
            }),
            tab: s.optional(s.string({ description: "The tab of an Excel file" })),
          }),
        ),
        problem: s.optional(s.string({ description: "Why it is no database" })),
      }),
    ),
    files: s.array(s.string(), {
      description:
        "The URIs of the data files in no database, .json files aside, which are most often something else",
    }),
    more: s.boolean({ description: "There are others: look under a folder" }),
  }),
});

/** The tables of files: their columns and how many rows they have. */
export const ListTables = command("tables", {
  title: "Tables of Data Files",
  description:
    "The tables that data files are for SQL (org.statewalker.sql-tables/query): their names, their columns with the types, how many rows, and for an Excel tab the cells read.",
  categories: ["Files"],
  tags: ["tables.read"],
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
  categories: ["Files"],
  tags: ["tables.run"],
  access: "read",
  expose: ["agent", "mcp"],
  input: {},
  output: s.object({ stopped: s.integer() }),
});

/** Opens a data file as tables, with an editor for SQL and the rows it answers. */
export const OpenSql = command("open", {
  title: "Query with SQL",
  description:
    "Opens a data file (CSV, TSV, Parquet, JSON, Arrow, Excel), a database of several or a .sql file as tables, asked in SQL.",
  categories: ["Files"],
  tags: ["tables"],
  keywords: ["sql", "duckdb", "csv", "parquet", "excel", "table", "query"],
  access: "read",
  input: s.strict({ file: s.string({ description: "The file's resource URI" }) }),
  output: s.object({ surfaceId: s.string() }),
  errors: {
    "not-found": reading["not-found"],
    "not-a-table": reading["not-a-table"],
    "old-excel": reading["old-excel"],
    "not-a-database": reading["not-a-database"],
  },
});

/** Files of a query, as the server part is told of them: it gets their bytes only when asked. */
export interface EngineFile {
  /** Its URI. */
  id?: string;
  name: string;
  size: number;
  ranges?: Record<string, string>;
  /** The tables wanted of it, and why it can't be read. */
  tables?: { name: string; sheet?: string; range?: string }[];
  problem?: string;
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
    params?: Readonly<Record<string, string | number | boolean | null>>,
  ): Promise<SqlAnswer | EngineProblem | "gone">;
  save(
    key: string,
    owner: string,
    sql: string,
    format: "csv" | "parquet",
    time: number,
  ): Promise<{ bytes: Uint8Array } | EngineProblem | "gone">;
  stop(owner: string): Promise<number>;
  /** A file that the application ships for sites. */
  shipped(name: string): Promise<Uint8Array | undefined>;
}
export const SqlEngine = adapter<SqlEngineApi>("engine");

/** A file whose tables a site asks, as its build reads it. */
export interface SiteFile {
  uri: string;
  name: string;
  /** Its size and when it changed, by which the engine knows it again. */
  size: number;
  date: number;
  /** The tables wanted of it (a database's); all it has when absent. */
  tables?: SiteTable[];
  /** Its content; absent for one that is not there. */
  read?: () => AsyncIterable<Uint8Array>;
}
/** A table a database names: its name, the tab it is, and its cells there. */
export type SiteTable = { name: string; sheet?: string; range?: string };

/** What a site's builder uses of this fragment: a site's pages ask the same tables. */
export interface SqlSitesApi {
  /** What a file is to a query in its folder; undefined for one that is asked only by a database
   * that names it, or never. */
  kind(name: string): "database" | "table" | undefined;
  /** The files that the text of a database's file names, by their URIs, with their tables; a text:
   * why there are none. */
  tables(text: string): { uri: string; name: string; tables: SiteTable[] }[] | string;
  /** All rows of a query, asked on the host as the runtime: the builder gives the files' content,
   * and reads it as whoever may. An Error says why there is no answer. */
  answer(files: readonly SiteFile[], sql: string): Promise<SqlAnswer>;
  /** A file of the engine as a site serves it (`SITE_FILES`); undefined where the application does
   * not ship them. */
  file(name: string): Promise<Uint8Array | undefined>;
}
export const SqlSites = adapter<SqlSitesApi>("sites");

/** What a file asks: a data file its tables, a `.sql` file its query. */
export interface SqlQuestion {
  /** The query of a `.sql` file. */
  sql?: string;
  /** The names it leaves open, `$room`. */
  names: string[];
  /** The files it reads, itself first: who may not read each of them may not have its answer. */
  reads: string[];
  /** Another one when any of them changed. */
  stamp: string;
}
type Refusal = Failed<string, object>;
/** What a fragment asks of data files to show it in its own way, as a map its layers. Refusals have
 * the codes of `QuerySql`, and `not-yours` where a file it reads is hidden from who asks. */
export interface SqlAnswersApi {
  question(file: string): Promise<SqlQuestion | Refusal>;
  /** The tables of what it reads. Here and below, `stamp` is that of the question: refused as
   * `changed` when it is another one by now. */
  tables(file: string, stamp?: string): Promise<TableInfo[] | Refusal>;
  answer(
    file: string,
    sql: string,
    limits: {
      params?: Readonly<Record<string, string | number | boolean | null>>;
      seconds?: number;
      rows: number;
      /** Characters, as JSON. */
      size: number;
      stamp?: string;
    },
  ): Promise<SqlAnswer | Refusal>;
}
export const SqlAnswers = adapter<SqlAnswersApi>("answers");

/** What a page of a site imports: `database`, `saved` and `DuckDBClient` (src/site/sql.ts). */
export const SITE_CODE = "sql.js";
/** The engine that `SITE_CODE` starts when a page asks its first query: its worker, and DuckDB. */
export const SITE_FILES = [
  "engine.js",
  ...["duckdb", "trampolines", "parquet", "excel", "json"].map((name) => `${name}.wasm.gzip`),
];
/** The most rows and characters of an answer that a site keeps. */
export const SITE_ROWS = 100_000;
export const SITE_ANSWER = 10_000_000;
