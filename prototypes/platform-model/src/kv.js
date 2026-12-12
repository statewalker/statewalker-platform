// PROTOTYPE: the one storage port every cell uses: a synchronous JSON key-value store.
// On workerd / CellB it sits on the Durable Object's SQLite (`ctx.storage.sql`, the API both hosts
// share, see do-active-runtime's instance.js); in Node tests it is a Map.
// Replaces: kernel.core RuntimeStorage, workspace.core json-per-key-store, system.profile's
// Web Storage wrapper — three storage shapes for the same need.

export function sqlKv(sql) {
  sql.exec("CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)");
  return {
    get: (k) => {
      const row = sql.exec("SELECT v FROM kv WHERE k = ?", k).toArray()[0];
      return row ? JSON.parse(row.v) : undefined;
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
        .map((r) => [r.k, JSON.parse(r.v)]),
  };
}

export function memoryKv(map = new Map()) {
  return {
    get: (k) => (map.has(k) ? structuredClone(map.get(k)) : undefined),
    put: (k, v) => void map.set(k, structuredClone(v)),
    delete: (k) => void map.delete(k),
    list: (prefix = "") =>
      [...map.entries()].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1)),
  };
}
