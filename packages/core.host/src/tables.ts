// The tables of a Durable Object's SQLite as values: what an app runtime that ran in its own object
// stored, handed to the facet it runs in once its application has a supervisor
// (@statewalker/core.host.workerd `runtimeSupervisor`).

import type { DoSqlStorage } from "@statewalker/db-sqlite-do";

/** A table: the statement that makes it, and its rows. */
export interface StoredTable {
  name: string;
  sql: string;
  rows: Record<string, unknown>[];
}

const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;

/** Every table of `storage`, but SQLite's and the runtime's own (`sqlite_*`, workerd's `_cf_*`). */
export const tablesOf = ({ sql }: Pick<DoSqlStorage, "sql">): StoredTable[] =>
  sql
    .exec("SELECT name, sql FROM sqlite_master WHERE type = 'table'")
    .toArray()
    .map((t) => ({ name: String(t.name), sql: String(t.sql) }))
    .filter(({ name }) => !name.startsWith("sqlite_") && !name.startsWith("_cf_"))
    .map((t) => ({
      ...t,
      rows: sql
        .exec(`SELECT * FROM ${quoted(t.name)}`)
        .toArray()
        .map((r) => ({ ...r })),
    }));

/** Writes `tables` into `storage`: a row it has already, by its key, is replaced. */
export function putTables({ sql }: Pick<DoSqlStorage, "sql">, tables: readonly StoredTable[]) {
  const has = new Set(tablesOf({ sql }).map((t) => t.name));
  for (const { name, sql: create, rows } of tables) {
    if (!has.has(name)) sql.exec(create);
    for (const row of rows) {
      const columns = Object.keys(row);
      sql.exec(
        `INSERT OR REPLACE INTO ${quoted(name)} (${columns.map(quoted).join(", ")})
          VALUES (${columns.map(() => "?").join(", ")})`,
        ...Object.values(row),
      );
    }
  }
}
