// The server part: DuckDB in a Durable Object. A few databases are kept in memory for a minute, each
// over the same files' content, so that an agent's next question finds its tables ready. Nothing is
// stored. A query gives the thread back ten times a second: the host answers others meanwhile.

import { defineServer, type ServerContext, type ServerOf } from "@statewalker/core.sdk";
import { type EngineFile, type EngineProblem, MAX_SAVED, type SqlEngineApi } from "./api.js";
import { Database, type Format, type Params, SqlError } from "./engine/database.js";
import { duckDbParts, hasDuckDb } from "./engine/parts.js";

/** The most databases at a time, and how long one waits for the next question (ms). */
const MOST = 3;
const IDLE = 60_000;
/** How long the next bytes of a file are waited for, and a question by who has just opened (ms). */
const COMING = 20_000;
const ASKED = 5_000;

type Ctx = ServerContext;

interface Held {
  files: EngineFile[];
  /** The files while they come: their bytes, how many are there, and whose load it is. */
  coming?: { load: number; bytes: Uint8Array[]; there: number[] } | undefined;
  /** The files, all there, until the first question makes the database of them. */
  bytes?: Uint8Array[] | undefined;
  database?: Promise<Database>;
  /** The last of what is asked of it: one query at a time. */
  last: Promise<unknown>;
  busy: number;
  used: number;
  /** Until when it is kept for who opened it. */
  kept: number;
  timer?: ReturnType<typeof setTimeout>;
}
/** What an instance holds: never another's, as a Worker's objects may not wait for each other. */
interface Memory {
  held: Map<string, Held>;
  /** Who has queries running, and which are to end. */
  running: Set<{ owner: string; stopped: boolean }>;
}
const memories = new WeakMap<object, Memory>();
function memoryOf({ storage }: Ctx): Memory {
  const own = memories.get(storage) ?? { held: new Map(), running: new Set() };
  memories.set(storage, own);
  return own;
}

const drop = ({ held }: Memory, key: string) => {
  clearTimeout(held.get(key)?.timer);
  held.delete(key);
};
function touch(m: Memory, key: string, at: Held) {
  at.used = Date.now();
  clearTimeout(at.timer);
  at.timer = setTimeout(
    () => (at.busy ? touch(m, key, at) : drop(m, key)),
    at.coming ? COMING : IDLE,
  );
}
/** Whether there is room for one more: the one used longest ago goes, unless it is at work, comes,
 * or was just opened. */
function madeRoom(m: Memory): boolean {
  const { held } = m;
  if (held.size < MOST) return true;
  const [oldest] = [...held]
    .filter(([, h]) => !h.busy && !h.coming && h.kept < Date.now())
    .sort(([, a], [, b]) => a.used - b.used);
  if (oldest) drop(m, oldest[0]);
  return !!oldest;
}
let loads = 0;

const problemOf = (e: unknown): EngineProblem => ({
  problem: e instanceof SqlError ? e.code : "unreadable",
  message: String((e as Error)?.message ?? e),
});

/** `act` on the database of `key`, after what was asked before; "gone" when its files are to come
 * again (the object slept meanwhile). */
async function on<T>(
  m: Memory,
  key: string,
  owner: string,
  act: (db: Database, stopped: () => boolean) => Promise<T>,
): Promise<T | EngineProblem | "gone"> {
  const { held, running } = m;
  const at = held.get(key);
  if (!at) return "gone";
  const { bytes, files } = at;
  if (!at.database && !bytes) return "gone";
  const run = { owner, stopped: false };
  running.add(run);
  at.busy++;
  at.kept = 0;
  const stopped = () => run.stopped;
  const work = at.last.then(async (): Promise<T | EngineProblem> => {
    try {
      if (run.stopped) return { problem: "stopped", message: "" };
      at.database ??= (async () =>
        Database.open(
          await duckDbParts(),
          files.map(({ size: _, ...file }, i) => ({
            ...file,
            ...(!file.problem && { bytes: bytes?.[i] as Uint8Array }),
          })),
          { stopped },
        ))();
      at.bytes = undefined;
      const db = await at.database;
      const answer = await act(db, stopped);
      return answer;
    } catch (e) {
      // not opened, or ended with its memory: the next question starts anew
      const db = await at.database?.catch(() => undefined);
      if (!db || db.broken) drop(m, key);
      return problemOf(e);
    }
  });
  at.last = work;
  try {
    return await work;
  } finally {
    running.delete(run);
    at.busy--;
    if (held.get(key) === at) touch(m, key, at);
  }
}

/** Takes the files as they are once every byte is there. */
function arrived(at: Held) {
  if (!at.coming?.bytes.every((b, i) => b.length === at.coming?.there[i])) return;
  at.bytes = at.coming.bytes;
  at.coming = undefined;
  at.kept = Date.now() + ASKED;
}

export const methods = {
  open: async (ctx: Ctx, key: string, files: EngineFile[]) => {
    if (!hasDuckDb()) return "none" as const;
    const m = memoryOf(ctx);
    // its files come for another question, or there is no room yet: both end by themselves, as
    // every query has its limit and a load that stands still is dropped
    for (;;) {
      const at = m.held.get(key);
      if (at?.database || at?.bytes) {
        at.kept = Date.now() + ASKED;
        touch(m, key, at);
        return "ready" as const;
      }
      if (!at && madeRoom(m)) break;
      await new Promise((next) => setTimeout(next, 20));
    }
    const load = ++loads;
    const fresh: Held = {
      files,
      coming: { load, bytes: files.map((f) => new Uint8Array(f.size)), there: files.map(() => 0) },
      last: Promise.resolve(),
      busy: 0,
      used: 0,
      kept: 0,
    };
    m.held.set(key, fresh);
    arrived(fresh);
    touch(m, key, fresh);
    return fresh.coming ? { missing: load } : ("ready" as const);
  },
  put: (ctx: Ctx, key: string, load: number, file: number, bytes: Uint8Array) => {
    const m = memoryOf(ctx);
    const at = m.held.get(key);
    const to = at?.coming?.bytes[file];
    if (!at?.coming || at.coming.load !== load || !to) return "gone" as const;
    const offset = at.coming.there[file] as number;
    if (offset + bytes.length > to.length) return "gone" as const;
    to.set(bytes, offset);
    at.coming.there[file] = offset + bytes.length;
    arrived(at);
    touch(m, key, at);
    return "kept" as const;
  },
  forget: (ctx: Ctx, key: string, load: number) => {
    const m = memoryOf(ctx);
    if (m.held.get(key)?.coming?.load === load) drop(m, key);
  },
  tables: (ctx: Ctx, key: string, owner: string) =>
    on(memoryOf(ctx), key, owner, async (db) => ({ tables: db.tables })),
  query: (
    ctx: Ctx,
    key: string,
    owner: string,
    sql: string,
    limits: { rows: number; size: number; time: number },
    params?: Params,
  ) =>
    on(memoryOf(ctx), key, owner, (db, stopped) => db.query(sql, { ...limits, stopped }, params)),
  save: (ctx: Ctx, key: string, owner: string, sql: string, format: Format, time: number) =>
    on(memoryOf(ctx), key, owner, async (db, stopped) => {
      return { bytes: await db.save(sql, format, { time, stopped, size: MAX_SAVED }) };
    }),
  stop: (ctx: Ctx, owner: string) => {
    const its = [...memoryOf(ctx).running].filter((r) => r.owner === owner && !r.stopped);
    for (const run of its) run.stopped = true;
    return its.length;
  },
  shipped: async (ctx: Ctx, name: string) => ctx.shipped?.read(name),
} satisfies ServerOf<SqlEngineApi>;

export const server = defineServer(methods);
