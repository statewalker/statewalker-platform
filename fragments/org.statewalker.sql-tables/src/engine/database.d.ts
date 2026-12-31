import type { DuckDbParts } from "./parts.js";
import { type Wanted } from "./sheets.js";
/** What a query does not return: why, in a word, and what DuckDB says. */
export declare class SqlError extends Error {
  readonly code:
    | "sql"
    | "time"
    | "stopped"
    | "memory"
    | "unreadable"
    | "old-excel"
    | "kind"
    | "large";
  constructor(code: SqlError["code"], message: string);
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
  columns: {
    name: string;
    type: string;
  }[];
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
  columns: {
    name: string;
    type: string;
  }[];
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
/** The files an answer is saved as, all that DuckDB may write. */
export type Format = "csv" | "parquet";
export declare class Database {
  #private;
  readonly tables: Table[];
  private constructor();
  /** The files as tables, in a database that reaches nothing else. A file it can't read is refused
   * with an SqlError. */
  static open(
    parts: DuckDbParts,
    files: readonly TableFile[],
    limits?: Partial<Limits>,
  ): Promise<Database>;
  /** Whether it can't answer any more: DuckDB ended while it ran (its memory). */
  get broken(): boolean;
  /** Runs one statement, which reads and changes no table, and answers its first rows. */
  query(sql: string, limits: Limits, params?: Params): Promise<Answer>;
  /** All rows of one statement as a file, of at most `size` bytes. A larger one is refused, and the
   * database ends with it: the memory it took is not given back otherwise. */
  save(
    sql: string,
    format: Format,
    limits: Omit<Limits, "rows"> & {
      size: number;
    },
  ): Promise<Uint8Array>;
}
//# sourceMappingURL=database.d.ts.map
