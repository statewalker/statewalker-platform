import type { SqlAnswer, TableInfo } from "../src/api.js";
import type { Format, Params, TableFile } from "../src/engine/database.js";
export declare class EngineProblem extends Error {
  readonly code: string;
  constructor(code: string, message: string);
}
export interface Opened {
  tables: TableInfo[];
  functions: string[];
}
export type GivenFile = TableFile;
export declare class PageEngine {
  #private;
  /** The tables of `files`. */
  open(files: readonly GivenFile[]): Promise<Opened>;
  /** The rows of a query, with values for its `$name`s; one that still runs is ended for it. */
  query(sql: string, rows: number, params?: Params): Promise<SqlAnswer>;
  /** All rows of a query as a file's bytes; what runs is ended for it. */
  save(sql: string, format: Format): Promise<Uint8Array>;
  /** Ends what runs: asked to, then with its worker, whose tables are read again. */
  stop(): Promise<void>;
  close(): void;
}
//# sourceMappingURL=engine.d.ts.map
