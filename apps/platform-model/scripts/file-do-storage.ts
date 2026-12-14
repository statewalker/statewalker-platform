// PROTOTYPE: a Durable Object's `ctx.storage` kept in a SQLite file, for `node scripts/run.ts
// serve node`: a restart of the server keeps every profile (settings, the user's mounts, the
// vault's ciphertext), runtime and fragment. The same limits as @statewalker/db-sqlite-do/fake
// (in memory, for tests), whose code this follows: no SQL-level transactions or PRAGMA, at most
// 100 bound parameters, BLOBs bound and read as ArrayBuffer, values at most ~2 MB.

import { mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { DoSqlStorage } from "@statewalker/db-sqlite-do";

const MAX_BOUND_PARAMETERS = 100;
const MAX_VALUE_BYTES = 2e6;
const NOT_AUTHORIZED = /^\s*(BEGIN|COMMIT|END|ROLLBACK|SAVEPOINT|RELEASE|PRAGMA)\b/i;
const EMPTY_BLOB = new Uint8Array(1).subarray(0, 0);

const fromInteger = (v: unknown) =>
  typeof v === "bigint" &&
  v >= BigInt(Number.MIN_SAFE_INTEGER) &&
  v <= BigInt(Number.MAX_SAFE_INTEGER)
    ? Number(v)
    : v;

function bind(value: unknown) {
  const tooBig = () => new Error("SQL error: bind sync KV cursor: string or blob too big");
  if (ArrayBuffer.isView(value))
    throw new TypeError("DO storage: bind a BLOB as an ArrayBuffer, not a typed array");
  if (typeof value === "string" && Buffer.byteLength(value) > MAX_VALUE_BYTES) throw tooBig();
  if (value instanceof ArrayBuffer) {
    if (value.byteLength > MAX_VALUE_BYTES) throw tooBig();
    return value.byteLength === 0 ? EMPTY_BLOB : new Uint8Array(value);
  }
  if (typeof value === "number" && Number.isSafeInteger(value)) return BigInt(value);
  return value;
}

/** Storages in `dir`, one file per object key ("profile:alice" → profile%3Aalice.sqlite). */
export function fileDoStorages(dir: string): (key: string) => DoSqlStorage {
  mkdirSync(dir, { recursive: true });
  return (key) => {
    const db = new DatabaseSync(`${dir}/${encodeURIComponent(key)}.sqlite`);
    return {
      sql: {
        exec(query: string, ...bindings: unknown[]) {
          if (NOT_AUTHORIZED.test(query))
            throw new Error("SQL error: prepare SQL cursor: not authorized");
          if (bindings.length > MAX_BOUND_PARAMETERS)
            throw new Error("SQL error: prepare SQL cursor: too many SQL variables");
          const statement = db.prepare(query);
          let rows: Record<string, unknown>[] = [];
          if (bindings.length === 0 && statement.columns().length === 0) db.exec(query);
          else {
            statement.setReadBigInts(true);
            rows = statement.all(...(bindings.map(bind) as never[])) as Record<string, unknown>[];
          }
          const out = rows.map((row) =>
            Object.fromEntries(
              Object.entries(row).map(([k, v]) => [
                k,
                v instanceof Uint8Array ? v.slice().buffer : fromInteger(v),
              ]),
            ),
          );
          return { toArray: () => out };
        },
      },
      async transaction<T>(closure: () => Promise<T>): Promise<T> {
        db.exec("BEGIN");
        try {
          const result = await closure();
          db.exec("COMMIT");
          return result;
        } catch (error) {
          if (db.isTransaction) db.exec("ROLLBACK");
          throw error;
        }
      },
    } as unknown as DoSqlStorage;
  };
}
