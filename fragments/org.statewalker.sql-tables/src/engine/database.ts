// A DuckDB in memory over the files it is given, and nothing else: each file becomes a table, or a
// table per tab, then the settings are locked. It is the same code in a page's worker and in a Durable
// Object. A query runs in parts of a tenth of a second, and between two of them it can be stopped and
// the host does its other work.

import { statementsOf } from "../statements.js";
import { arrowStream, type Room } from "./arrow.js";
import { type Kind, kindOf } from "./kinds.js";
import type { DuckDbParts } from "./parts.js";
import type { ExtensionName } from "./realm.js";
import { sheetsOf, type Wanted } from "./sheets.js";
import { type ArrowColumn, type ArrowType, typeName, valueAt } from "./values.js";

/** What a query does not return: why, in a word, and what DuckDB says. */
export class SqlError extends Error {
  readonly code:
    | "sql"
    | "time"
    | "stopped"
    | "memory"
    | "unreadable"
    | "old-excel"
    | "kind"
    | "large";
  constructor(code: SqlError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

export interface TableFile {
  /** Its name, `sales.csv`: a table of one file is named by it. */
  name: string;
  /** Its content; absent when it could not be read, and why (`problem`). */
  bytes?: Uint8Array;
  problem?: string;
  /** What its tables say they are of (`Table.file`). */
  id?: string;
  /** The tables wanted of it and their names; all it has when absent. */
  tables?: readonly Wanted[];
  /** The cells of a tab's table, by the tab's name, instead of those found. */
  ranges?: Readonly<Record<string, string>>;
}

export interface Table {
  name: string;
  columns: { name: string; type: string }[];
  rows: number;
  /** The file it is of, by its `id`. */
  file?: string;
  /** The tab it is, and its cells there. */
  sheet?: string;
  range?: string;
  /** The columns read as texts, as they hold values of several kinds. */
  asText?: string[];
  /** How many formulas its file holds without their results: they read as NULL. */
  unsaved?: number;
  /** Why there is no such table: its tab is "empty" or "gone", it is "not-found", an "old-excel"
   * file, or what the engine says. */
  problem?: string;
}

export interface Answer {
  columns: { name: string; type: string }[];
  rows: unknown[][];
  /** Whether there are more rows than those. */
  more: boolean;
  /** How long it took, in milliseconds. */
  took: number;
}

export interface Limits {
  /** The most rows answered. */
  rows: number;
  /** The most characters they take, as JSON. */
  size?: number;
  /** The longest it runs, in milliseconds. */
  time: number;
  /** Asked between two parts of it; `ended` too, which says why it is to end. */
  ended?: () => SqlError | undefined;
  stopped?: () => boolean;
}

/** A value given to a query, which the engine binds: it is never a part of the SQL. */
export type Param = string | number | boolean | null | Date;
/** Values by the names a query uses: { room: "Kitchen" } for `$room`. */
export type Params = Readonly<Record<string, Param>>;

interface Bindings {
  instantiateWasm: unknown;
  instantiate(progress: () => void): Promise<unknown>;
  open(config: object): void;
  connect(): { _conn?: number; conn?: number };
  registerFileBuffer(name: string, bytes: Uint8Array): void;
  dropFile(name: string): void;
  startPendingQuery(connection: number, sql: string, stream: boolean): Uint8Array | null;
  createPrepared(connection: number, sql: string): number;
  closePrepared(connection: number, statement: number): void;
  runPrepared(connection: number, statement: number, values: unknown[]): Uint8Array;
  pollPendingQuery(connection: number): Uint8Array | null;
  insertArrowFromIPCStream(
    connection: number,
    bytes: Uint8Array,
    options: { name: string; schema: string; create: boolean },
  ): void;
  copyFileToBuffer(name: string): Uint8Array;
  globFiles(path: string): { fileSize?: number }[];
  cancelPendingQuery(connection: number): boolean;
  fetchQueryResults(connection: number): Uint8Array | null;
}
interface ArrowTable {
  schema: { fields: { name: string; type: ArrowType }[] };
  batches: { numRows: number; getChildAt(i: number): ArrowColumn | null }[];
}
interface Engine {
  realm: typeof import("./realm.js");
  footers: Record<ExtensionName, string>;
  createDuckDB(bundle: object, logger: object, runtime: object): Promise<Bindings>;
  BROWSER_RUNTIME: object;
  VoidLogger: new () => object;
  tableFromIPC(parts: Uint8Array): ArrowTable;
}

let engine: Promise<Engine> | undefined;
const loadEngine = () => {
  engine ??= loadCode();
  return engine;
};
async function loadCode(): Promise<Engine> {
  // made by scripts/engine.ts; large, so loaded at the first query only
  // biome-ignore lint/suspicious/noTsIgnore: not there before the package is built
  // @ts-ignore
  const code = await import("../generated/duckdb.js");
  return code as unknown as Engine;
}

const EXTENSIONS: Record<Kind, ExtensionName[]> = {
  csv: [],
  parquet: ["parquet"],
  xlsx: ["excel"],
  json: ["json"],
  arrow: [],
};
/** The files an answer is saved as, all that DuckDB may write. */
export type Format = "csv" | "parquet";
const SAVED: Record<Format, { path: string; options: string }> = {
  csv: { path: "answer.csv", options: "format csv, header" },
  parquet: { path: "answer.parquet", options: "format parquet, compression zstd" },
};
/** The most memory DuckDB takes for its tables and its work. */
const MEMORY = "512MB";
/** The most bytes that the columns of compressed Arrow files take once out: no more of them would
 * fit into DuckDB's memory. */
const UNPACKED = 400_000_000;
/** The longest a file is read. */
const LOADING = 60_000;

/** What may stand before a statement: spaces, comments, and an `explain` of it. */
const GAP = String.raw`(?:\s|--[^\n]*(?:\n|$)|/\*[\s\S]*?\*/)*`;
const LEADING = new RegExp(
  String.raw`^${GAP}(?:explain\b${GAP}(?:analyze\b${GAP})?(?:\([^)]*\)${GAP})?)?`,
  "i",
);
/** The statements that read: `copy` writes a file, `commit` ends the transaction they run in. */
const READS =
  /^(?:\(|(?:select|from|with|values|table|describe|desc|show|summarize|pivot|unpivot)\b)/i;

const pause = () => new Promise<void>((next) => setTimeout(next, 0));
const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;
/** A file's name without its end. */
const stem = (name: string) => name.replace(/\.\w+$/, "");
const text = (value: string) => `'${value.replaceAll("'", "''")}'`;
/** DuckDB's own words, without what is about its C++. */
const said = (e: unknown) =>
  String((e as Error)?.message ?? e)
    .replace(/^Error: /, "")
    .trim();

/** Whether a file that can't be read is a table with its problem, beside others that can. */
const isLenient = (files: readonly TableFile[]) => files.length > 1 || !!files[0]?.tables;
const old = (name: string): never => {
  throw new SqlError("old-excel", name);
};

export class Database {
  readonly tables: Table[] = [];
  #db: Bindings;
  #connection: number;
  #tableFromIPC: Engine["tableFromIPC"];
  #broken = false;

  private constructor(db: Bindings, tableFromIPC: Engine["tableFromIPC"]) {
    this.#db = db;
    this.#tableFromIPC = tableFromIPC;
    const c = db.connect();
    this.#connection = (c._conn ?? c.conn) as number;
  }

  /** The files as tables, in a database that reaches nothing else. A file it can't read is refused
   * with an SqlError. */
  static async open(
    parts: DuckDbParts,
    files: readonly TableFile[],
    limits: Partial<Limits> = {},
  ): Promise<Database> {
    const lenient = isLenient(files);
    const kinds = files.map(({ name, bytes = new Uint8Array() }) => {
      const kind = kindOf(name);
      // among several, one that can't be read is a table with its problem
      if (lenient && (!kind || kind === "xls")) return "none";
      // an old Excel file, whatever its name says, or a protected one: both are of this format
      if (kind === "xls" || (kind === "xlsx" && bytes[0] === 0xd0 && bytes[1] === 0xcf))
        return lenient ? "none" : old(name);
      if (!kind) throw new SqlError("kind", name);
      return kind;
    });
    const { realm, footers, createDuckDB, BROWSER_RUNTIME, VoidLogger, tableFromIPC } =
      await loadEngine();
    const { duckdb, trampolines, extensions } = parts;
    const bytesOf = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    realm.use({
      trampolines,
      extensions,
      footers: {
        parquet: bytesOf(footers.parquet),
        excel: bytesOf(footers.excel),
        json: bytesOf(footers.json),
      },
    });
    realm.surroundings.globalThis.DUCKDB_RUNTIME = BROWSER_RUNTIME;
    const mainModule = "duckdb.wasm";
    const db = await createDuckDB(
      { mainModule, base: { mainModule } },
      new VoidLogger(),
      BROWSER_RUNTIME,
    );
    await new Promise<void>((done, failed) => {
      db.instantiateWasm = (
        imports: WebAssembly.Imports,
        ok: (i: WebAssembly.Instance, m: WebAssembly.Module) => void,
      ) => {
        WebAssembly.instantiate(duckdb, imports).then((i) => ok(i, duckdb), failed);
        return {};
      };
      db.instantiate(() => {}).then(() => done(), failed);
    });
    db.open({ allowUnsignedExtensions: true, query: { queryPollingInterval: 100 } });
    const database = new Database(db, tableFromIPC);
    await database.#load(files, kinds, limits.stopped);
    return database;
  }

  /** Whether it can't answer any more: DuckDB ended while it ran (its memory). */
  get broken() {
    return this.#broken;
  }

  async #load(files: readonly TableFile[], kinds: (Kind | "none")[], stopped?: () => boolean) {
    const limits = { rows: 100_000, time: LOADING, ...(stopped && { stopped }) };
    const run = (sql: string) => this.#run(sql, limits);
    const wanted = new Set(kinds.flatMap((k) => (k === "none" ? [] : EXTENSIONS[k])));
    // an answer is saved as Parquet, whatever it is of
    for (const name of wanted.add("parquet")) await run(`load '/${name}.duckdb_extension.wasm'`);
    const until = Date.now() + LOADING;
    const room: Room = {
      left: UNPACKED,
      async pause() {
        await pause();
        const code = stopped?.() ? "stopped" : Date.now() > until ? "time" : undefined;
        if (code) throw new SqlError(code, code);
      },
    };
    const paths = files.map((_, i) => `f${i}.${kinds[i]}`);
    files.forEach(({ bytes }, i) => {
      if (bytes && kinds[i] !== "none" && kinds[i] !== "arrow")
        this.#db.registerFileBuffer(paths[i] as string, bytes);
    });
    await run(`set memory_limit = ${text(MEMORY)}`);
    const may = [...paths, ...Object.values(SAVED).map((s) => s.path)];
    await run(`set allowed_paths = [${may.map(text).join(", ")}]`);
    await run("set enable_external_access = false");
    for (const [i, file] of files.entries()) {
      const kind = kinds[i] as Kind | "none";
      const before = this.tables.length;
      let problem = file.problem ?? (file.bytes ? undefined : "not-found");
      if (!problem && kind === "none") problem = "old-excel";
      if (!problem)
        try {
          if (kind === "xlsx") await this.#sheets(file, paths[i] as string, run);
          else
            await this.#whole(file, kind as Exclude<Kind, "xlsx">, paths[i] as string, run, room);
        } catch (e) {
          if (e instanceof SqlError && e.code !== "sql") throw e;
          problem = said(e);
          if (!isLenient(files)) throw new SqlError("unreadable", problem);
        }
      if (problem) {
        this.tables.length = before;
        for (const { name } of file.tables ?? [{ name: stem(file.name) }])
          this.tables.push({ name: this.#free(name), columns: [], rows: 0, problem });
      }
      if (file.id !== undefined) for (const t of this.tables.slice(before)) t.file = file.id;
      if (file.bytes && kind !== "parquet") this.#db.dropFile(paths[i] as string);
    }
    await run("set lock_configuration = true");
    await this.#describe(run);
  }

  /** A file that is one table. */
  async #whole(
    file: TableFile,
    kind: Exclude<Kind, "xlsx">,
    path: string,
    run: (sql: string) => Promise<Answer>,
    room: Room,
  ) {
    const [first, ...others] = file.tables ?? [{ name: stem(file.name) }];
    const name = this.#free(first?.name ?? stem(file.name));
    const bytes = file.bytes as Uint8Array;
    // Parquet is read as it is asked, and in parts; a text once
    if (kind === "parquet")
      await run(`create view ${quoted(name)} as select * from read_parquet(${text(path)})`);
    else if (kind === "arrow") {
      try {
        const options = { name, schema: "main", create: true };
        const stream = await arrowStream(bytes, room);
        this.#db.insertArrowFromIPCStream(this.#connection, stream, options);
      } catch (e) {
        throw this.#problem(e);
      }
      // it says nothing of a stream it makes no table of
      await run(`from ${quoted(name)} limit 0`);
    } else {
      const make = (options: string) =>
        run(
          `create table ${quoted(name)} as select * from read_${kind}(${text(path)}, ${options})`,
        );
      await make("sample_size = 100000").catch((e) => {
        if (!(e instanceof SqlError) || e.code !== "sql") throw e;
        // a column holds something else further down: its type is found from all its rows; and a
        // JSON file may be one large object
        const large = Math.max(16_777_216, Math.min(bytes.length + 1, 200_000_000));
        return make(`sample_size = -1${kind === "json" ? `, maximum_object_size = ${large}` : ""}`);
      });
    }
    this.tables.push({ name, columns: [], rows: 0 });
    // the same table by its other names
    for (const other of others) {
      const as = this.#free(other.name);
      await run(`create view ${quoted(as)} as from ${quoted(name)}`);
      this.tables.push({ name: as, columns: [], rows: 0 });
    }
  }

  async #sheets(file: TableFile, path: string, run: (sql: string) => Promise<Answer>) {
    for (const sheet of await sheetsOf(file.bytes as Uint8Array, file.ranges, file.tables)) {
      const name = this.#free(sheet.as ?? sheet.name);
      const { range, header, unsaved } = sheet;
      const table: Table = { name, columns: [], rows: 0, sheet: sheet.name };
      this.tables.push(table);
      if (!range) {
        table.problem = sheet.gone ? "gone" : "empty";
        continue;
      }
      table.range = range;
      if (unsaved) table.unsaved = unsaved;
      const read = (more = "") =>
        `from read_xlsx(${text(path)}, sheet = ${text(sheet.name)}, range = ${text(range)}${header === undefined ? "" : `, header = ${header}`}${more})`;
      try {
        await run(`create table ${quoted(name)} as ${read()}`);
      } catch (e) {
        if (e instanceof SqlError && e.code !== "sql") throw e;
        try {
          table.asText = await this.#mixed(name, read, run);
        } catch (e) {
          if (e instanceof SqlError && e.code !== "sql") throw e;
          table.problem = said(e);
        }
      }
    }
  }

  /** The table of a tab where a column holds values of several kinds: that one as texts, which lose
   * nothing, the others by their kind. Answers the names of the columns read as texts. */
  async #mixed(
    name: string,
    read: (more?: string) => string,
    run: (sql: string) => Promise<Answer>,
  ): Promise<string[]> {
    await run(`create temp table typed as ${read(", ignore_errors = true")}`);
    await run(`create temp table words as ${read(", all_varchar = true")}`);
    try {
      const { rows } = await run(
        "select column_name, data_type from duckdb_columns() where table_name = 'typed' order by column_index",
      );
      const columns = rows.map(([column, type]) => ({
        column: quoted(String(column)),
        own: String(column),
        dated: /^(DATE|TIME)/.test(String(type)),
      }));
      // what is no value of its column's kind is NULL there, and a word here
      const { rows: lost } = await run(
        `select ${columns.map(({ column }) => `count(words.${column}) > count(typed.${column})`).join(", ")} from typed positional join words`,
      );
      const mixed = columns.filter((_, i) => lost[0]?.[i]);
      const chosen = columns.map((c) =>
        !mixed.includes(c)
          ? `typed.${c.column}`
          : // a date's own cell holds the number of its day
            c.dated
            ? `coalesce(typed.${c.column}::varchar, words.${c.column}) as ${c.column}`
            : `words.${c.column}`,
      );
      await run(
        `create table ${quoted(name)} as select ${chosen.join(", ")} from typed positional join words`,
      );
      return mixed.map((c) => c.own);
    } finally {
      await run("drop table if exists typed");
      await run("drop table if exists words");
    }
  }

  /** `name`, or with a number at its end where a table has it. */
  #free(name: string): string {
    const taken = new Set(this.tables.map((t) => t.name.toLowerCase()));
    const own = name.trim() || "table";
    for (let n = 1; ; n++) {
      const wanted = n === 1 ? own : `${own} ${n}`;
      if (!taken.has(wanted.toLowerCase())) return wanted;
    }
  }

  async #describe(run: (sql: string) => Promise<Answer>) {
    const { rows } = await run(
      "select table_name, column_name, data_type from duckdb_columns() where not internal order by table_oid, column_index",
    );
    for (const table of this.tables) {
      if (table.problem) continue;
      table.columns = rows
        .filter(([of]) => of === table.name)
        .map(([, name, type]) => ({ name: String(name), type: String(type) }));
      table.rows = Number((await run(`select count(*) from ${quoted(table.name)}`)).rows[0]?.[0]);
    }
  }

  /** Runs one statement, which reads and changes no table, and answers its first rows. */
  async query(sql: string, limits: Limits, params?: Params): Promise<Answer> {
    if (!params) return this.#reading(sql, () => this.#run(sql, limits));
    try {
      return await this.#reading(sql, () => this.#bound(sql, limits, params));
    } finally {
      // there is none when the query was refused before
      if (!this.#broken)
        await this.#run("deallocate asked", { rows: 1, time: LOADING }).catch(() => {});
    }
  }

  /** Runs `sql` with values for what it leaves open. Each is bound to a variable of DuckDB, and the
   * statement is executed with those: what runs in parts takes its values no other way. */
  async #bound(sql: string, limits: Limits, params: Params): Promise<Answer> {
    const given = new Map(
      Object.entries(params).map(([name, value]) => [name.toLowerCase(), value]),
    );
    const names = statementsOf(sql)[0]?.names ?? [];
    const values = names.flatMap((name, i) => {
      const value = given.get(name.toLowerCase());
      if (value === undefined) return []; // DuckDB says that it has no value
      this.#set(`asked_${i}`, value);
      // quoted, as it may be a word of SQL: $from, $to
      return [`${quoted(name)} := getvariable('asked_${i}')`];
    });
    await this.#run(`prepare asked as ${sql}`, limits);
    return this.#run(`execute asked${values.length ? `(${values.join(", ")})` : ""}`, limits);
  }

  /** Gives a variable of DuckDB a value, which is bound. */
  #set(variable: string, value: Param) {
    const [bound, type] =
      value instanceof Date
        ? [value.toISOString().slice(0, -1), "timestamp"]
        : // a whole number as one: 2026, not 2026.0, where it is made a text
          Number.isSafeInteger(value)
          ? [value, "bigint"]
          : [value, undefined];
    try {
      const statement = this.#db.createPrepared(
        this.#connection,
        `set variable ${variable} = $1${type ? `::${type}` : ""}`,
      );
      try {
        this.#db.runPrepared(this.#connection, statement, [bound]);
      } finally {
        this.#db.closePrepared(this.#connection, statement);
      }
    } catch (e) {
      throw this.#problem(e);
    }
  }

  /** All rows of one statement as a file, of at most `size` bytes. A larger one is refused, and the
   * database ends with it: the memory it took is not given back otherwise. */
  save(
    sql: string,
    format: Format,
    limits: Omit<Limits, "rows"> & { size: number },
  ): Promise<Uint8Array> {
    const { path, options } = SAVED[format];
    return this.#reading(sql, async () => {
      this.#db.registerFileBuffer(path, new Uint8Array());
      try {
        // the statement is one, and whole: a comment at its end stays on its line
        const one = sql.replace(/[\s;]+$/, "");
        const copy = `copy (${one}\n) to ${text(path)} (${options}, use_tmp_file false)`;
        const large = () => {
          const [file] = this.#db.globFiles(path);
          if ((file?.fileSize ?? 0) <= limits.size) return undefined;
          this.#broken = true;
          return new SqlError("large", "");
        };
        const { time, stopped } = limits;
        await this.#run(copy, { rows: 1, time, ended: large, ...(stopped && { stopped }) });
        const why = large();
        if (why) throw why;
        return this.#db.copyFileToBuffer(path);
      } finally {
        if (!this.#broken) this.#db.dropFile(path);
      }
    });
  }

  /** `act` on a statement that reads, alone, while no table can change. */
  async #reading<T>(sql: string, act: () => Promise<T>): Promise<T> {
    const only = new SqlError(
      "sql",
      "Only a query is run here: select, from, with, describe, pivot…",
    );
    const own = sql.replace(LEADING, "");
    if (!READS.test(own)) throw only;
    const whole = { rows: 1, time: Number.POSITIVE_INFINITY };
    await this.#run("begin transaction read only", whole);
    try {
      // DuckDB itself says when there is more than one statement, of which one might end this
      // transaction
      this.#prepare(sql);
      // and that it is one which answers rows, as only those stand in parentheses: what comes before
      // it was read by us, not by DuckDB
      try {
        this.#prepare(`from (${own.replace(/[\s;]+$/, "")}\n)`);
      } catch (e) {
        throw this.#broken ? e : only;
      }
      return await act();
    } finally {
      if (!this.#broken)
        await this.#run("rollback", whole).catch(() => {
          this.#broken = true;
        });
    }
  }

  /** Throws what is wrong with `sql`, which is not run. */
  #prepare(sql: string) {
    try {
      this.#db.closePrepared(this.#connection, this.#db.createPrepared(this.#connection, sql));
    } catch (e) {
      throw this.#problem(e);
    }
  }

  async #run(sql: string, limits: Limits): Promise<Answer> {
    const started = Date.now();
    const db = this.#db;
    const connection = this.#connection;
    const check = () => {
      const code = limits.stopped?.()
        ? "stopped"
        : Date.now() - started > limits.time
          ? "time"
          : undefined;
      const why = code ? new SqlError(code, code) : limits.ended?.();
      if (!why) return;
      db.cancelPendingQuery(connection);
      throw why;
    };
    try {
      let head = db.startPendingQuery(connection, sql, true);
      while (!head) {
        await pause();
        check();
        head = db.pollPendingQuery(connection);
      }
      const answer: Answer = { columns: [], rows: [], more: false, took: 0 };
      answer.columns = this.#tableFromIPC(head).schema.fields.map(({ name, type }) => ({
        name,
        type: typeName(type),
      }));
      let size = 0;
      while (!answer.more) {
        await pause();
        check();
        const part = db.fetchQueryResults(connection);
        // null: it is still at work
        if (!part) continue;
        if (!part.length) break;
        const table = this.#tableFromIPC(joined(head, part));
        for (const batch of table.batches) {
          const columns = table.schema.fields.map((_, i) => batch.getChildAt(i) as ArrowColumn);
          for (let row = 0; row < batch.numRows && !answer.more; row++) {
            const values = columns.map((column) => valueAt(column, row));
            size += limits.size ? JSON.stringify(values).length : 0;
            answer.more = answer.rows.length >= limits.rows || size > (limits.size ?? Infinity);
            if (!answer.more) answer.rows.push(values);
          }
        }
      }
      if (answer.more) db.cancelPendingQuery(connection);
      answer.took = Date.now() - started;
      return answer;
    } catch (e) {
      throw this.#problem(e);
    }
  }

  #problem(e: unknown): SqlError {
    if (e instanceof SqlError) return e;
    const message = said(e);
    // the WebAssembly ended: what is left of it can't be trusted
    if (e instanceof WebAssembly.RuntimeError || /Aborted|memory access/.test(message)) {
      this.#broken = true;
      return new SqlError("memory", message);
    }
    return new SqlError(/Out of Memory/i.test(message) ? "memory" : "sql", message);
  }
}

function joined(a: Uint8Array, b: Uint8Array): Uint8Array {
  const all = new Uint8Array(a.length + b.length);
  all.set(a);
  all.set(b, a.length);
  return all;
}
