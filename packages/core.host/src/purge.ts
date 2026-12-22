// Deleting what a Durable Object stores: every table of its SQLite (the kv and the storages kept
// beside it), but SQLite's and the runtime's own (`sqlite_*`, workerd's `_cf_*`), which cannot be
// dropped. Used when an app runtime's removal window closes (statewalker-root#741).

import type { DoSqlStorage } from "@statewalker/db-sqlite-do";

export function dropTables(storage: DoSqlStorage): void {
  const { sql } = storage;
  const tables = sql
    .exec("SELECT name FROM sqlite_master WHERE type = 'table'")
    .toArray()
    .map((r) => String(r.name))
    .filter((t) => !t.startsWith("sqlite_") && !t.startsWith("_cf_"));
  for (const t of tables) sql.exec(`DROP TABLE IF EXISTS "${t.replaceAll('"', '""')}"`);
}
