// PROTOTYPE (statewalker/statewalker-root#974): the test fragment of the FragmentDO prototype.
//
// Its server half keeps a counter in its instance's SQLite (its facet's), burns CPU for N ms,
// writes M KB, and has an alarm that bumps a second counter. Its runtime half provides one
// adapter, `Counter`, that calls its instance (the main one, or a keyed one), and two commands
// over it. `VARIANT` is the constant the build rewrites to make N archives that differ only by it
// (the "many codes" limit); v2 changes `VERSION`.
import {
  adapterToken,
  command,
  commandToken,
  defineFragment,
  defineServer,
  type FragmentLink,
  provide,
} from "@statewalker/core.kernel";

export const ID = "org.example.counter";
const VERSION = "1.0.0";
const VARIANT = "v0";

export interface Counter {
  bump(key?: string): Promise<CounterState>;
  read(key?: string): Promise<CounterState>;
}
export interface CounterState {
  count: number;
  alarms: number;
  version: string;
  variant: string;
  key: string | null;
}
export const Counter = adapterToken<Counter>(`${ID}/counter`);
export const Bump = commandToken<{ key?: string }, CounterState>(`${ID}/bump`);
export const Read = commandToken<{ key?: string }, CounterState>(`${ID}/read`);

const TABLE = "CREATE TABLE IF NOT EXISTS counter_blobs (id INTEGER PRIMARY KEY, data BLOB)";

const server = defineServer({
  read: ({ kv, key }): CounterState => ({
    count: kv.get<number>("count") ?? 0,
    alarms: kv.get<number>("alarms") ?? 0,
    version: VERSION,
    variant: VARIANT,
    key: key ?? null,
  }),
  bump: (ctx): CounterState => {
    ctx.kv.put("count", (ctx.kv.get<number>("count") ?? 0) + 1);
    return server.read(ctx);
  },
  /** Burns the CPU for `ms` milliseconds; answers how many loops it ran. */
  burn: (_ctx, ms: number): number => {
    const end = Date.now() + ms;
    let n = 0;
    while (Date.now() < end) n++;
    return n;
  },
  /** Writes `kb` KB into the instance's own table; answers the table's total bytes. */
  write: ({ storage }, kb: number): number => {
    // the instance's SQLite (a Durable Object's `storage.sql` where the host passes the storage)
    const sql = (storage as unknown as { sql?: typeof storage }).sql ?? storage;
    sql.exec(TABLE);
    sql.exec("INSERT INTO counter_blobs (data) VALUES (?)", new Uint8Array(kb * 1024));
    return Number(
      sql.exec("SELECT COALESCE(SUM(LENGTH(data)), 0) AS n FROM counter_blobs").one().n,
    );
  },
  /** Sets the instance's alarm `ms` from now. */
  arm: ({ alarm }, ms: number): number => {
    const at = Date.now() + ms;
    alarm.set(at);
    return at;
  },
  /** The alarm (`ALARM`): bumps `alarms`. */
  alarm: ({ kv }): void => {
    kv.put("alarms", (kv.get<number>("alarms") ?? 0) + 1);
  },
});

type Link = FragmentLink<typeof server>;

const remote = (f: Link, key?: string) => (key ? f.instance(key).server : f.server);

export default defineFragment({
  id: ID,
  version: VERSION,
  title: "Counter (prototype)",
  server,
  contributes: (f: Link) => [
    provide(Counter, {
      level: "workspace",
      create: () => ({
        bump: (key?: string) => remote(f, key).bump() as Promise<CounterState>,
        read: (key?: string) => remote(f, key).read() as Promise<CounterState>,
      }),
    }),
    command(Bump, async (scope, { key }) => scope.workspace.require(Counter).bump(key), "Bump"),
    command(Read, async (scope, { key }) => scope.workspace.require(Counter).read(key), "Read"),
  ],
});
