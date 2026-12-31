// The server part: DuckDB in a Durable Object. A few databases are kept in memory for a minute, each
// over the same files' content, so that an agent's next question finds its tables ready. Nothing is
// stored. A query gives the thread back ten times a second: the host answers others meanwhile.

import { defineServer, type ServerContext, type ServerOf } from "@statewalker/core.sdk";
import type { EngineFile, EngineProblem, SqlEngineApi } from "./api.js";
import { Database, SqlError } from "./engine/database.js";
import { duckDbParts, hasDuckDb } from "./engine/parts.js";

/** The most databases at a time, and how long one waits for the next question (ms). */
const MOST = 3;
const IDLE = 60_000;

type Ctx = ServerContext;

interface Held {
  files: EngineFile[];
  /** The files while they come. */
  bytes: Uint8Array[] | undefined;
  database?: Promise<Database>;
  /** The last of what is asked of it: one query at a time. */
  last: Promise<unknown>;
  busy: number;
  used: number;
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
  at.timer = setTimeout(() => (at.busy ? touch(m, key, at) : drop(m, key)), IDLE);
}
/** Room for one more: the one used longest ago goes, one at work only once it is done. */
function makeRoom(m: Memory) {
  const { held } = m;
  const waiting = [...held].filter(([, h]) => !h.busy).sort(([, a], [, b]) => a.used - b.used);
  while (held.size >= MOST && waiting.length) drop(m, (waiting.shift() as [string, Held])[0]);
}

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
  const stopped = () => run.stopped;
  const work = at.last.then(async (): Promise<T | EngineProblem> => {
    try {
      if (run.stopped) return { problem: "stopped", message: "" };
      at.database ??= (async () =>
        Database.open(
          await duckDbParts(),
          files.map(({ name, ranges }, i) => ({
            name,
            bytes: bytes?.[i] as Uint8Array,
            ...(ranges && { ranges }),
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

const methods = {
  open: (ctx: Ctx, key: string, _owner: string, files: EngineFile[]) => {
    if (!hasDuckDb()) return "none" as const;
    const m = memoryOf(ctx);
    const at = m.held.get(key);
    if (at?.database) return "ready" as const;
    if (!at) makeRoom(m);
    const fresh: Held = {
      files,
      bytes: files.map((f) => new Uint8Array(f.size)),
      last: Promise.resolve(),
      busy: 0,
      used: 0,
    };
    drop(m, key);
    m.held.set(key, fresh);
    touch(m, key, fresh);
    return "missing" as const;
  },
  put: (ctx: Ctx, key: string, file: number, offset: number, bytes: Uint8Array) => {
    const to = memoryOf(ctx).held.get(key)?.bytes?.[file];
    if (!to || offset + bytes.length > to.length) return "gone" as const;
    to.set(bytes, offset);
    return "kept" as const;
  },
  tables: (ctx: Ctx, key: string, owner: string) =>
    on(memoryOf(ctx), key, owner, async (db) => ({ tables: db.tables })),
  query: (
    ctx: Ctx,
    key: string,
    owner: string,
    sql: string,
    limits: { rows: number; size: number; time: number },
  ) => on(memoryOf(ctx), key, owner, (db, stopped) => db.query(sql, { ...limits, stopped })),
  stop: (ctx: Ctx, owner: string) => {
    const its = [...memoryOf(ctx).running].filter((r) => r.owner === owner && !r.stopped);
    for (const run of its) run.stopped = true;
    return its.length;
  },
} satisfies ServerOf<SqlEngineApi>;

export const server = defineServer(methods);
