import { type Infer } from "@statewalker/core.sdk/schema";
export declare const ID = "org.statewalker.sql-tables";
/** The component of the view, drawn by the client half. */
export declare const SQL_PANEL = "SqlPanel";
export declare const SQL_TYPE: string;
/** The most rows an answer has, in the page and of a command. */
export declare const MAX_ROWS = 10000;
export declare const COMMAND_ROWS = 1000;
/** The most characters an answer of a command takes, as JSON. */
export declare const MAX_ANSWER = 250000;
/** The most bytes of files a command reads, and the page. */
export declare const MAX_BYTES = 200000000;
export declare const PAGE_BYTES = 1000000000;
/** The seconds a command's query runs, when it does not say, and at the most. */
export declare const SECONDS = 20;
export declare const MAX_SECONDS = 120;
/** The most files a question names, and the most tables a database's file has. */
export declare const MAX_FILES = 10;
export declare const MAX_TABLES = 50;
/** The most bytes of an answer that a command saves as a file. */
export declare const MAX_SAVED = 30000000;
declare const TableSchema: import("@statewalker/core.sdk/schema").Schema<
  {
    asText?: string[] | undefined;
    columns: {
      name: string;
      type: string;
    }[];
    file?: string | undefined;
    name: string;
    problem?: string | undefined;
    range?: string | undefined;
    rows: number;
    sheet?: string | undefined;
    unsaved?: number | undefined;
  },
  {
    asText?: string[] | undefined;
    columns: {
      name: string;
      type: string;
    }[];
    file?: string | undefined;
    name: string;
    problem?: string | undefined;
    range?: string | undefined;
    rows: number;
    sheet?: string | undefined;
    unsaved?: number | undefined;
  }
>;
export type TableInfo = Infer<typeof TableSchema>;
declare const AnswerSchema: import("@statewalker/core.sdk/schema").Schema<
  {
    columns: {
      name: string;
      type: string;
    }[];
    more: boolean;
    rows: unknown[][];
    took: number;
  },
  {
    columns: {
      name: string;
      type: string;
    }[];
    more: boolean;
    rows: unknown[][];
    took: number;
  }
>;
export type SqlAnswer = Infer<typeof AnswerSchema>;
/** Asks files in SQL, as the caller may read them; on the host's own engine, with no page open. */
export declare const QuerySql: import("@statewalker/core.sdk").CommandToken<
  {
    files: string[];
    params?: Record<string, string | number | boolean | null> | undefined;
    ranges?: Record<string, string> | undefined;
    rows?: number | undefined;
    seconds?: number | undefined;
    sql?: string | undefined;
  },
  {
    columns: {
      name: string;
      type: string;
    }[];
    more: boolean;
    rows: unknown[][];
    took: number;
  },
  {
    "not-found": {
      file: string;
    };
    "not-a-table": {
      file: string;
    };
    "old-excel": {
      file: string;
    };
    unreadable: {
      reason: string;
    };
    "too-large": {
      megabytes: number;
    };
    "no-engine": {};
    "no-time": {
      seconds: number;
    };
    "no-memory": {};
    stopped: {};
    "not-a-database": {
      file: string;
      reason: string;
    };
    sql: {
      message: string;
    };
    "no-query": {};
  }
>;
/** Writes all rows of a query as a file. */
export declare const SaveAnswer: import("@statewalker/core.sdk").CommandToken<
  {
    files: string[];
    ranges?: Record<string, string> | undefined;
    replace?: boolean | undefined;
    seconds?: number | undefined;
    sql?: string | undefined;
    to: string;
  },
  {
    size: number;
    uri: string;
  },
  {
    "not-found": {
      file: string;
    };
    "not-a-table": {
      file: string;
    };
    "old-excel": {
      file: string;
    };
    unreadable: {
      reason: string;
    };
    "too-large": {
      megabytes: number;
    };
    "no-engine": {};
    "no-time": {
      seconds: number;
    };
    "no-memory": {};
    stopped: {};
    "not-a-database": {
      file: string;
      reason: string;
    };
    sql: {
      message: string;
    };
    "no-query": {};
    "not-saved-so": {
      file: string;
    };
    exists: {
      file: string;
    };
    "answer-large": {
      megabytes: number;
    };
  }
>;
/** Makes a database of files: a file of its own, which names them. */
export declare const MakeDatabase: import("@statewalker/core.sdk").CommandToken<
  {
    files: string[];
    folder?: string | undefined;
    name?: string | undefined;
    open?: boolean | undefined;
  },
  {
    tables: string[];
    uri: string;
  },
  {
    "not-found": {
      file: string;
    };
    "not-a-table": {
      file: string;
    };
    "old-excel": {
      file: string;
    };
    unreadable: {
      reason: string;
    };
    "too-large": {
      megabytes: number;
    };
    "no-engine": {};
    "no-time": {
      seconds: number;
    };
    "no-memory": {};
    stopped: {};
    "not-a-database": {
      file: string;
      reason: string;
    };
    "too-many": {
      most: number;
    };
  }
>;
/** Changes which tables a database has, and their names. */
export declare const ChangeDatabase: import("@statewalker/core.sdk").CommandToken<
  {
    add?: string[] | undefined;
    cells?: Record<string, string> | undefined;
    database: string;
    remove?: string[] | undefined;
    rename?: Record<string, string> | undefined;
  },
  {
    tables: string[];
    uri: string;
  },
  {
    "not-found": {
      file: string;
    };
    "not-a-table": {
      file: string;
    };
    "old-excel": {
      file: string;
    };
    unreadable: {
      reason: string;
    };
    "too-large": {
      megabytes: number;
    };
    "no-engine": {};
    "no-time": {
      seconds: number;
    };
    "no-memory": {};
    stopped: {};
    "not-a-database": {
      file: string;
      reason: string;
    };
    "no-table": {
      table: string;
    };
    "name-taken": {
      table: string;
    };
    "too-many": {
      most: number;
    };
  }
>;
/** The tables of files: their columns and how many rows they have. */
export declare const ListTables: import("@statewalker/core.sdk").CommandToken<
  {
    files: string[];
    ranges?: Record<string, string> | undefined;
  },
  {
    tables: {
      asText?: string[] | undefined;
      columns: {
        name: string;
        type: string;
      }[];
      file?: string | undefined;
      name: string;
      problem?: string | undefined;
      range?: string | undefined;
      rows: number;
      sheet?: string | undefined;
      unsaved?: number | undefined;
    }[];
  },
  {
    "not-found": {
      file: string;
    };
    "not-a-table": {
      file: string;
    };
    "old-excel": {
      file: string;
    };
    unreadable: {
      reason: string;
    };
    "too-large": {
      megabytes: number;
    };
    "no-engine": {};
    "no-time": {
      seconds: number;
    };
    "no-memory": {};
    stopped: {};
    "not-a-database": {
      file: string;
      reason: string;
    };
  }
>;
/** Ends the caller's queries that run on the host. */
export declare const StopQueries: import("@statewalker/core.sdk").CommandToken<
  {},
  {
    stopped: number;
  },
  {}
>;
/** Opens a data file as tables, with an editor for SQL and the rows it answers. */
export declare const OpenSql: import("@statewalker/core.sdk").CommandToken<
  {
    file: string;
  },
  {
    surfaceId: string;
  },
  {
    "not-found": {
      file: string;
    };
    "not-a-table": {
      file: string;
    };
    "old-excel": {
      file: string;
    };
    "not-a-database": {
      file: string;
      reason: string;
    };
  }
>;
/** Files of a query, as the server part is told of them: it gets their bytes only when asked. */
export interface EngineFile {
  /** Its URI. */
  id?: string;
  name: string;
  size: number;
  ranges?: Record<string, string>;
  /** The tables wanted of it, and why it can't be read. */
  tables?: {
    name: string;
    sheet?: string;
    range?: string;
  }[];
  problem?: string;
}
export type EngineProblem = {
  problem: string;
  message: string;
};
/** The engine, in the fragment's server part. The fragment's own: whoever may read a file asks the
 * commands, which check it. */
export interface SqlEngineApi {
  /** The database of `key`, whose files' content it names. `missing`: its files are to be `put` by
   * this caller, with the number answered; others who ask for it wait until they are there. */
  open(
    key: string,
    files: EngineFile[],
  ): Promise<
    | "ready"
    | "none"
    | {
        missing: number;
      }
  >;
  /** The next bytes of a file; "gone" where they are not waited for any more. */
  put(key: string, load: number, file: number, bytes: Uint8Array): Promise<"gone" | "kept">;
  /** Its files can't be read: whoever waits for them tries itself. */
  forget(key: string, load: number): Promise<void>;
  tables(
    key: string,
    owner: string,
  ): Promise<
    | {
        tables: TableInfo[];
      }
    | EngineProblem
    | "gone"
  >;
  query(
    key: string,
    owner: string,
    sql: string,
    limits: {
      rows: number;
      size: number;
      time: number;
    },
    params?: Readonly<Record<string, string | number | boolean | null>>,
  ): Promise<SqlAnswer | EngineProblem | "gone">;
  save(
    key: string,
    owner: string,
    sql: string,
    format: "csv" | "parquet",
    time: number,
  ): Promise<
    | {
        bytes: Uint8Array;
      }
    | EngineProblem
    | "gone"
  >;
  stop(owner: string): Promise<number>;
}
export declare const SqlEngine: import("@statewalker/core.sdk").AdapterToken<SqlEngineApi>;
//# sourceMappingURL=api.d.ts.map
