// What a tab gives the moves of its applications to and from a server (core.host moving.ts): where it notes
// them, and how it reads the databases it is about to send.

import {
  type MoveLog,
  type MoveNote,
  type MovingHost,
  memoryLog,
} from "@statewalker/core.host/moving";

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

/** The moves of this tab's runtimes, in IndexedDB: a note is written before its step, and must
 * outlive the tab. In memory where there is none (a test). */
export function moveLog(name: string): MoveLog {
  if (typeof indexedDB === "undefined") return memoryLog();
  const opening = indexedDB.open(name, 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore("moves", { keyPath: "runtime" });
  const db = done(opening);
  db.catch(() => {}); // told to each who asks
  const reads = async () => (await db).transaction("moves").objectStore("moves");
  const write = async (change: (store: IDBObjectStore) => void) => {
    const tx = (await db).transaction("moves", "readwrite", { durability: "strict" });
    change(tx.objectStore("moves"));
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  };
  return {
    get: async (runtime) => done<MoveNote | undefined>((await reads()).get(runtime)),
    put: (d) => write((s) => s.put(d)),
    delete: (runtime) => write((s) => s.delete(runtime)),
    list: async () => done<MoveNote[]>((await reads()).getAll()),
  };
}

/** What of SQLite WASM a database is read with. */
interface Sqlite {
  oo1: {
    DB: new () => {
      pointer?: number;
      exec(sql: string, options: object): unknown;
      close(): void;
    };
  };
  capi: Record<string, number> & {
    sqlite3_deserialize(...args: unknown[]): number;
  };
  wasm: { allocFromTypedArray(bytes: Uint8Array): number };
}

/** Opens a database from its bytes, in memory. */
export function imageReader(sqlite3: unknown): MovingHost["read"] {
  const { oo1, capi, wasm } = sqlite3 as Sqlite;
  return (bytes) => {
    const db = new oo1.DB();
    // SQLite in a memory of its own has no log: a database written in WAL mode is read as one
    // without (the two version bytes of its header)
    const image = bytes.slice();
    image[18] = image[19] = 1;
    const rc = capi.sqlite3_deserialize(
      db.pointer,
      "main",
      wasm.allocFromTypedArray(image),
      image.byteLength,
      image.byteLength,
      (capi.SQLITE_DESERIALIZE_FREEONCLOSE ?? 1) | (capi.SQLITE_DESERIALIZE_READONLY ?? 4),
    );
    if (rc) {
      db.close();
      throw new Error(`The database does not open (${rc})`);
    }
    return {
      rows: (sql) => {
        const rows: Record<string, unknown>[] = [];
        db.exec(sql, { rowMode: "object", resultRows: rows });
        return rows;
      },
      close: () => db.close(),
    };
  };
}
