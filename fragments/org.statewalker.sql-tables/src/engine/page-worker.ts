// The page's engine: DuckDB in a worker, over the bytes it is given. It hears `stop` between two parts
// of a query, as the server part does; a query that hears nothing is ended with its worker (client/).

import { Database, type Format, type Params, SqlError, type TableFile } from "./database.js";
import { PAGE_BYTES } from "./kinds.js";
import { fetchDuckDb } from "./parts.js";

export type Asked =
  | { id: number; open: { files: TableFile[]; urls: Record<string, string> } }
  | { id: number; query: { sql: string; rows: number; params?: Params } }
  | { id: number; save: { sql: string; format: Format } }
  | { stop: true };
export type Told =
  | { id: number; value: unknown }
  | {
      id: number;
      /** `broken`: the engine can't answer any more. */
      problem: { code: string; message: string; broken?: boolean };
    };

/** What the worker needs of its scope. */
interface Scope {
  onmessage: ((event: { data: Asked }) => void) | null;
  postMessage(told: Told): void;
}

export function servePage(scope: Scope): void {
  let database: Database | undefined;
  let stopped = false;
  /** One at a time: a connection holds one query. */
  let last: Promise<unknown> = Promise.resolve();
  const act = async (asked: Asked): Promise<unknown> => {
    if ("open" in asked) {
      const { files, urls } = asked.open;
      const parts = await fetchDuckDb((file) => urls[file] as string)();
      database = await Database.open(parts, files, { stopped: () => stopped });
      const functions = await database.query(
        "select distinct function_name from duckdb_functions() where regexp_matches(function_name, '^[a-z][a-z0-9_]+$') order by 1",
        { rows: 5000, time: 10_000 },
      );
      return { tables: database.tables, functions: functions.rows.map(([name]) => name) };
    }
    if ("query" in asked && database)
      return database.query(
        asked.query.sql,
        {
          rows: asked.query.rows,
          time: Number.POSITIVE_INFINITY,
          stopped: () => stopped,
        },
        asked.query.params,
      );
    if ("save" in asked && database)
      return database.save(asked.save.sql, asked.save.format, {
        time: Number.POSITIVE_INFINITY,
        size: PAGE_BYTES,
        stopped: () => stopped,
      });
    return undefined;
  };
  scope.onmessage = ({ data: asked }) => {
    if ("stop" in asked) {
      stopped = true;
      return;
    }
    const { id } = asked;
    const work = last.then(() => {
      stopped = false;
      return act(asked);
    });
    last = work.catch(() => {});
    work.then(
      (value) => scope.postMessage({ id, value }),
      (e: Error) =>
        scope.postMessage({
          id,
          problem: {
            code: e instanceof SqlError ? e.code : "engine",
            message: e.message,
            ...(database?.broken && { broken: true }),
          },
        }),
    );
  };
}
