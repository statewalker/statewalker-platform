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
  // a fragment may keep people's own tables here: their triggers do nothing more
  for (const { name } of sql
    .exec("SELECT name FROM sqlite_master WHERE type = 'trigger'")
    .toArray())
    sql.exec(`DROP TRIGGER IF EXISTS ${quoted(String(name))}`);
  let left = tables;
  while (left.length) {
    // a table whose rows others refer to can't go before them
    const { kept, refused } = drop(storage, left);
    if (kept.length < left.length) {
      left = kept;
      continue;
    }
    // they refer to each other: without their rows, any can go
    (storage as DoSqlStorage & Transactions).transactionSync(() => {
      sql.exec("PRAGMA defer_foreign_keys = ON");
      for (const t of left) sql.exec(`DELETE FROM ${quoted(t)}`);
    });
    if (drop(storage, left).kept.length) throw refused;
    return;
  }
}

/** Every host's storage has it; db-sqlite-do's type does not say so. */
interface Transactions {
  transactionSync(run: () => void): void;
}

const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;

/** Drops those of `tables` that can be dropped now, and tells the others. */
function drop({ sql }: DoSqlStorage, tables: string[]): { kept: string[]; refused?: unknown } {
  let refused: unknown;
  const kept = tables.filter((t) => {
    try {
      sql.exec(`DROP TABLE IF EXISTS ${quoted(t)}`);
      return false;
    } catch (e) {
      refused = e;
      return true;
    }
  });
  return { kept, refused };
}
