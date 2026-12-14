// PROTOTYPE: the one storage port every cell uses: a synchronous JSON key-value store, in a table of
// the Durable Object's SQLite (`ctx.storage.sql`, the API workerd and CellB share). In the
// in-process host the same SQL runs on a stand-in storage (@statewalker/db-sqlite-do/fake).
// Replaces: kernel.core RuntimeStorage, workspace.core json-per-key-store, system.profile's
// Web Storage wrapper — three storage shapes for the same need.

import type { DoSqlStorage } from "@statewalker/db-sqlite-do";

export interface Kv {
  get<T = unknown>(key: string): T | undefined;
  put(key: string, value: unknown): void;
  delete(key: string): void;
  list(prefix?: string): [string, unknown][];
}

export function sqlKv(sql: DoSqlStorage["sql"]): Kv {
  sql.exec("CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)");
  return {
    get: <T>(k: string) => {
      const row = sql.exec("SELECT v FROM kv WHERE k = ?", k).toArray()[0];
      return row ? (JSON.parse(String(row.v)) as T) : undefined;
    },
    put: (k, v) => {
      sql.exec(
        "INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v",
        k,
        JSON.stringify(v),
      );
    },
    delete: (k) => {
      sql.exec("DELETE FROM kv WHERE k = ?", k);
    },
    list: (prefix = "") =>
      sql
        .exec("SELECT k, v FROM kv WHERE k >= ? AND k < ? ORDER BY k", prefix, `${prefix}￿`)
        .toArray()
        .map((r) => [String(r.k), JSON.parse(String(r.v))]),
  };
}
