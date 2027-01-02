// What an application uses of its host (statewalker/statewalker-root#1363). Each of its objects, the
// runtime's and its fragments' instances, counts for itself (`Meter`) over a storage that also holds
// it to the room its owner has left (`metered`). The runtime gathers the counts a few seconds after
// it was used and tells the host (runtime-cell.ts `reportUse`), which adds them to the day's row and
// answers how much room is left (applications.ts).

import { StorageError } from "@statewalker/core.sdk";
import type { DoSqlCursor, DoSqlStorage } from "@statewalker/db-sqlite-do";
import { databaseSize } from "./parts.js";

/** What is added up, by application and day (UTC). */
export const COUNTED = [
  /** Calls from outside: of the API, and messages over its pages' connections. */
  "requests",
  /** Bytes that came in and went out over those connections, and as files. */
  "received",
  "sent",
  /** Minutes in which it did anything. */
  "minutes",
  /** Rows of its databases, as SQLite counts them. */
  "rowsRead",
  "rowsWritten",
  /** Tokens of language models, read and written. */
  "modelTokens",
] as const;
export type Counted = (typeof COUNTED)[number];
export type Counts = Partial<Record<Counted, number>>;

/** The room an application's owner has left for all they keep here, as the host said `at` a time;
 * `left` is null where nothing limits them, which has to be said too: a limit may have held before. */
export interface Room {
  left: number | null;
  at: number;
}

/** Whether the owner has used all they may. */
export const isFull = (room: Room | undefined): boolean =>
  typeof room?.left === "number" && room.left <= 0;

/** What people read when there is none. */
export const FULL =
  "Your storage here is full: delete files or applications you no longer need, or ask a keeper of this server for more";

/** What is written when the storage is full: what a deletion keeps in its books, not contents. */
const SMALL = 16 * 1024;
/** How far over the limit small writes still go: past it, only these. */
const OVER = 1.1;
const TINY = 1024;

const sizeOf = (v: unknown): number =>
  typeof v === "string"
    ? v.length
    : ArrayBuffer.isView(v) || v instanceof ArrayBuffer
      ? v.byteLength
      : 8;

export class Meter {
  #counts: Counts = {};
  #minute = 0;
  #last: { rowsRead?: number; rowsWritten?: number } | undefined;
  /** The size its database may grow to; none: any. */
  ceiling: number | undefined;
  #at: number | undefined;

  add(counts: Counts): void {
    for (const [what, n] of Object.entries(counts) as [Counted, number][])
      if (n > 0) this.#counts[what] = (this.#counts[what] ?? 0) + n;
  }

  /** The application does something now. */
  active(now = Date.now()): void {
    const minute = Math.floor(now / 60_000);
    if (minute === this.#minute) return;
    this.#minute = minute;
    this.add({ minutes: 1 });
  }

  /** A query's rows are known once they were read: each cursor is counted when the next one starts. */
  query(cursor?: DoSqlCursor): void {
    const { rowsRead = 0, rowsWritten = 0 } = this.#last ?? {};
    this.#last = cursor as { rowsRead?: number; rowsWritten?: number } | undefined;
    this.add({ rowsRead, rowsWritten });
  }

  /** What was counted since it was last taken. */
  take(): Counts {
    this.query();
    const counts = this.#counts;
    this.#counts = {};
    return counts;
  }

  /** The database, of `size` now, may grow by what is left: once for each answer of the host, so
   * that a call after the other does not get it anew. */
  hold(room: Room | undefined, size: () => number): void {
    if (room?.at === this.#at) return;
    this.#at = room?.at;
    const left = room?.left ?? undefined;
    this.ceiling = left === undefined ? undefined : size() + Math.max(0, left);
  }
}

const WRITES = /^\s*(insert|replace|with\b[\s\S]*\binsert)\b/i;

/** `storage` with what it reads and writes counted by `meter`. Over the meter's ceiling it takes no
 * contents any more; reading and deleting, and the small writes that go with it, still work. */
export function metered<S extends DoSqlStorage>(storage: S, meter: Meter): S {
  const { sql } = storage;
  const exec = (query: string, ...bindings: unknown[]) => {
    if (meter.ceiling !== undefined && WRITES.test(query)) {
      const bytes = bindings.reduce((sum: number, v) => sum + sizeOf(v), 0);
      if (bytes > TINY) {
        const size = databaseSize(storage) + bytes;
        if (size > meter.ceiling && (bytes > SMALL || size > meter.ceiling * OVER))
          throw new StorageError("full", FULL);
      }
    }
    const cursor = sql.exec(query, ...bindings);
    meter.query(cursor);
    return cursor;
  };
  // the host's own objects, whose methods need them as `this`
  const over = <T extends object>(target: T, own: object): T =>
    new Proxy(target, {
      get(_, key) {
        if (Object.hasOwn(own, key)) return (own as Record<PropertyKey, unknown>)[key];
        const value = Reflect.get(target, key, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  return over(storage, { sql: over(sql, { exec }) });
}

/** What a message weighs, where that is known without writing it out again. */
export const weigh = (data: unknown): number =>
  typeof data === "string" || ArrayBuffer.isView(data) || data instanceof ArrayBuffer
    ? sizeOf(data)
    : 0;
