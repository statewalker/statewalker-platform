// The cells in one Node process on CellB (statewalker/statewalker-root#878): the app runtime's
// three Durable Object classes run in CellB's runtime in this process (`createCellRuntime`), as the
// devkit runs an application's Worker on CellB, without bundling it. Same env shape as the Worker
// (RUNTIME / FRAGMENT / PROFILE namespaces with getByName(name).call(method, args)); every call is
// CellB's RPC. Each object's storage is CellB's (`ctx.storage`, SQLite by node:sqlite), in memory
// by default or in a data directory (`data`), so a host started again over it has every object
// and its alarm; `sleep()` drops every live object and keeps the storages.
//
// The helpers stay a layer on top: `connect(runtime)` is a subscriber connection to a runtime's
// view hub over a MessageChannel, `sleep()` closes them, as eviction closes a Durable Object's
// sockets. `fetch(request)` is the edge (@statewalker/core.host/edge), as the Worker answers it;
// `debug` serves its debug routes. `api` calls a Durable Object directly (the tests' inspection),
// and like every host answers only the methods its kind lists (core.host rpc.ts). Alarms are
// the objects' own (`ctx.storage.setAlarm`), fired by CellB when they come, after an eviction or a
// restart too; `alarms()` lists them and `runAlarms(now)` fires those due at `now`, sooner than
// they come (a runtime's removal window is days long).

import { mkdirSync } from "node:fs";
import {
  type CellRuntime,
  createProjectRuntime,
  DurableObject,
  type DurableObjectStub,
  loadProjectBindings,
  type OpenCellSql,
  runInDurableObject,
  type SyncSqlDriver,
  type WranglerConfig,
} from "@statewalker/cellb";
import { nodeSqliteOpener } from "@statewalker/cellb/node";
import type { Env, Port } from "@statewalker/core.host";
import {
  AddressesCell,
  type AlarmPort,
  ArchiveStoreCell,
  type ConnectionKind,
  dispatch,
  FragmentCell,
  fragmentWorkflowClasses,
  type Kind,
  ProfileCell,
  RuntimeCell,
  workflowBindings,
} from "@statewalker/core.host";
import { edge } from "@statewalker/core.host/edge";
import { arrivals } from "@statewalker/core.host/moving";
import { type Catalog, type HostBindings, workflowsOf } from "@statewalker/core.sdk";
import { forRuntime, hex, verifyToken } from "@statewalker/core.sdk/access/tokens";
import { registerHostRoom } from "@statewalker/core.sdk/files";
import type { DoSqlStorage } from "@statewalker/db-sqlite-do";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { roomIn } from "./backends.js";
import { cellMoving, moveLog } from "./moving.js";
import { shippedIn } from "./shipped.js";

export type { Kind };

/** The Durable Object binding and class of each kind, as the Worker names them. */
const BINDINGS = {
  runtime: { binding: "RUNTIME", className: "AppRuntimeDO" },
  fragment: { binding: "FRAGMENT", className: "FragmentDO" },
  profile: { binding: "PROFILE", className: "ProfileDO" },
  store: { binding: "STORE", className: "ArchiveStoreDO" },
  addresses: { binding: "ADDRESSES", className: "AddressesDO" },
} as const satisfies Record<Kind, { binding: keyof Env; className: string }>;

/** The host's own database: the alarms the objects set, "<kind>:<name>" by object id, which
 * `alarms()` lists and `runAlarms()` fires (CellB keeps each alarm in its object's storage). */
const HOST_DB = "__host/alarms";

/** The Worker's name: the ids of its objects derive from it. */
const NAME = "local";

interface Stub {
  call(method: string, args?: unknown[]): Promise<unknown>;
}

interface HostObject {
  cell: object;
  call(method: string, args?: unknown[]): unknown;
  /** The object's alarm, fired now: the stored one is deleted first (the cell may set another). */
  fireAlarm(): Promise<unknown>;
}

/** Serves a connection of `kind` on `port` (the runtime's end of a MessageChannel). */
function serveOn(
  cell: RuntimeCell,
  kind: ConnectionKind,
  port: MessagePort,
  as?: { user: string; readOnly: boolean; token: string },
): void {
  const stop = cell.connect(kind, port as never, as, () => port.close());
  port.addEventListener("close", stop);
}

/** The databases CellB has open, by cell key: what `disk()` looks into. What the storage holds is
 * asked first, before the host opens a database of its own in it: CellB keeps the format it finds,
 * and in another it would open every object anew, empty. */
function tracked(open: OpenCellSql) {
  const stored = open.storedData?.(NAME);
  const drivers = new Map<string, SyncSqlDriver>();
  const opener = Object.assign(
    (cellKey: string): SyncSqlDriver => {
      const driver = open(cellKey);
      drivers.set(cellKey, driver);
      const close = driver.close.bind(driver);
      driver.close = () => {
        if (drivers.get(cellKey) === driver) drivers.delete(cellKey);
        close();
      };
      return driver;
    },
    open,
    stored ? { storedData: () => stored } : {},
  ) as OpenCellSql;
  return { opener, driver: (cellKey: string) => drivers.get(cellKey) };
}

/** A cell's SQL storage as `ctx.storage.sql` gives it (rows as objects), for inspection. */
function sqlOf(driver: SyncSqlDriver): DoSqlStorage {
  return {
    sql: {
      exec(query: string, ...bindings: unknown[]) {
        const { columnNames, rows } = driver.exec(query, bindings);
        const out = rows.map((row) =>
          Object.fromEntries(columnNames.map((c, i) => [c, row[i]] as const)),
        );
        return { toArray: () => out };
      },
    },
  } as unknown as DoSqlStorage;
}

export function localHost(
  catalog: Catalog,
  {
    debug = false,
    data,
    env: extra = {},
    bindings = {},
    shipped,
    arrive,
  }: {
    debug?: boolean;
    /** Where every object's storage is kept: a directory (one SQLite file per object, and CellB's
     * alarm index), so a host started again over it has every profile, mount, runtime and
     * fragment instance, and fires their alarms; by default in memory. */
    data?: string;
    /** More of the Worker's variables (RUNTIME_REMOVAL_DAYS). */
    env?: Record<string, string>;
    /** The host's bindings, given to the fragments that declare them (statewalker-platform#413):
     * none by default, as the in-process host has no Worker Loader of its own. */
    bindings?: HostBindings;
    /** The folder of the application's shipped files (core.sdk shipped.ts). */
    shipped?: string;
    /** How long an application a browser takes waits for its last step (`arrivals`). */
    arrive?: { claimMs?: number };
  } = {},
) {
  if (data) {
    mkdirSync(data, { recursive: true });
    registerHostRoom(() => roomIn(data));
  }
  const shippedFrom = shipped ? shippedIn(shipped) : undefined;
  const sql = tracked(nodeSqliteOpener(data));
  const hostDb = sql.opener(HOST_DB);
  hostDb.exec(
    "CREATE TABLE IF NOT EXISTS alarms (id TEXT PRIMARY KEY, kind TEXT, name TEXT, at INTEGER)",
    [],
  );
  /** The object's alarm port: CellB's alarm, recorded here for `alarms()`. An object an alarm
   * woke after a restart may not know its name: the record still has it. */
  const alarmsOf = (kind: Kind, ctx: Ctx): AlarmPort => {
    const id = ctx.id.toString();
    const name =
      ctx.id.name ??
      (hostDb.exec("SELECT name FROM alarms WHERE id = ?", [id]).rows[0]?.[0] as string);
    return {
      set: (at) => {
        hostDb.exec("INSERT OR REPLACE INTO alarms VALUES (?, ?, ?, ?)", [id, kind, name, at]);
        void ctx.storage.setAlarm(at);
      },
      delete: () => {
        hostDb.exec("DELETE FROM alarms WHERE id = ?", [id]);
        void ctx.storage.deleteAlarm();
      },
    };
  };

  type StorageWithAlarm = DoSqlStorage & {
    setAlarm(at: number): Promise<void>;
    deleteAlarm(): Promise<void>;
  };
  type Ctx = { id: { toString(): string; name?: string }; storage: StorageWithAlarm };

  abstract class Cell extends DurableObject<Env> implements HostObject {
    abstract cell: object & { alarm?(): unknown };
    abstract kind: Kind;
    get #ctx() {
      return this.ctx as unknown as Ctx;
    }

    call(method: string, args: unknown[] = []) {
      return dispatch(this.kind, this.cell, method, args);
    }

    /** The Durable Object's alarm: no longer listed (unless the cell sets another), then the
     * cell's own. */
    alarm() {
      hostDb.exec("DELETE FROM alarms WHERE id = ?", [this.#ctx.id.toString()]);
      return this.cell.alarm?.();
    }

    async fireAlarm() {
      await this.#ctx.storage.deleteAlarm();
      return this.alarm();
    }
  }

  class AppRuntimeDO extends Cell {
    kind = "runtime" as const;
    cell = new RuntimeCell(
      (this.ctx as unknown as Ctx).storage,
      this.env,
      catalog,
      alarmsOf("runtime", this.ctx as unknown as Ctx),
    );
  }

  class FragmentDO extends Cell {
    kind = "fragment" as const;
    cell = new FragmentCell(
      (this.ctx as unknown as Ctx).storage,
      catalog,
      this.env.RUNTIME,
      alarmsOf("fragment", this.ctx as unknown as Ctx),
      {
        ...(shippedFrom ? { shipped: shippedFrom } : {}),
        ...bindings,
        // the catalog's Workflows, by binding (each fragment gets its own: core.sdk bindingsOf)
        workflows: workflowBindings(catalog, this.env),
      },
      // its fragment's other instances (keyed fragment instances, statewalker-root#954)
      this.env.FRAGMENT,
    );
  }

  class ProfileDO extends Cell {
    kind = "profile" as const;
    cell = new ProfileCell((this.ctx as unknown as Ctx).storage);
  }

  /** The host's archive store, one object named "host" (statewalker-root#980). */
  class ArchiveStoreDO extends Cell {
    kind = "store" as const;
    cell = new ArchiveStoreCell((this.ctx as unknown as Ctx).storage);
  }

  /** The host's public addresses, one object named "host" (statewalker-root#1166). */
  class AddressesDO extends Cell {
    kind = "addresses" as const;
    cell = new AddressesCell((this.ctx as unknown as Ctx).storage);
  }

  const keys = generateKeypair();
  const vars = {
    ...(debug ? { DEBUG_API: "1" } : {}),
    AUTH_PUBLIC_KEY: hex(keys.publicKey),
    AUTH_SECRET_KEY: hex(keys.secretKey),
    AUTH_DEV: "1",
    AUTH_ARRIVALS: "1",
    ...extra,
  };
  const workflows = workflowsOf(catalog);
  /** The catalog's Workflows' entrypoints, one class each: a run is its fragment's class. */
  const workflowClasses = fragmentWorkflowClasses(
    catalog,
    class {
      constructor(
        readonly ctx: unknown,
        readonly env: Env,
      ) {}
    },
    (env: Env) => env.FRAGMENT,
  );
  // the Worker's configuration, as an application's wrangler.jsonc would hold it
  const config: WranglerConfig = {
    name: NAME,
    compatibility_date: "2026-11-01",
    vars,
    durable_objects: {
      bindings: Object.values(BINDINGS).map(({ binding, className }) => ({
        name: binding,
        class_name: className,
      })),
    },
    workflows: workflows.map((w) => ({
      binding: w.binding,
      name: w.workflow,
      class_name: w.className,
    })),
  };
  /** The runtime, once CellB has loaded what the configuration needs (its Workflows engine). */
  let runtime: CellRuntime | undefined;
  let closed = false;
  const ready: Promise<CellRuntime> = loadProjectBindings(config).then((loaded) => {
    if (closed) throw new Error("The host is closed");
    const project = createProjectRuntime(
      config,
      {
        default: { fetch: (request: Request, env: Env) => edge(request, env) },
        AppRuntimeDO,
        FragmentDO,
        ProfileDO,
        ArchiveStoreDO,
        AddressesDO,
        ...workflowClasses,
      },
      {
        openSql: sql.opener,
        files: new MemFilesApi(),
        bindings: loaded,
        // the objects stay in memory until `sleep()`: a connection's hub lives in its object;
        // and their databases stay open (in memory, a database closed is gone)
        hibernateAfterMs: false,
      },
    );
    if (project.unsupported.length)
      throw new Error(`CellB does not run: ${project.unsupported.join("; ")}`);
    runtime = project.runtime;
    return runtime;
  });
  ready.catch(() => {}); // seen by every call that awaits it
  const cells = async () => {
    if (closed) throw new Error("The host is closed");
    return ready;
  };
  const envOf = async () => (await cells()).env as unknown as Env;
  const stubOf = async (kind: Kind, name: string) =>
    (
      (await cells()).env[BINDINGS[kind].binding] as { getByName(n: string): DurableObjectStub }
    ).getByName(name);
  const call = async (kind: Kind, name: string, method: string, args: unknown[]) =>
    ((await stubOf(kind, name)) as unknown as Stub).call(method, args);
  /** A runtime's cell, in its object (woken if it sleeps). */
  const cellOf = async (name: string) =>
    runInDurableObject(await stubOf("runtime", name), (o: HostObject) => o.cell as RuntimeCell);
  /** The host's end of moves of whole applications (core.host moving.ts). */
  const moving = async () => {
    const env = await envOf();
    return cellMoving(await cells(), (request) => edge(request, env));
  };
  /** What it answers to moves, once those a stop left half way are put right. */
  let arriving: Promise<ReturnType<typeof arrivals>> | undefined;
  const arrived = () => {
    arriving ??= moving().then(async (host) => {
      const ends = arrivals(host, moveLog(data), { ...arrive, sites: await envOf() });
      await ends.recover();
      return ends;
    });
    return arriving;
  };
  const channels = new Set<MessageChannel>();
  const channel = () => {
    const c = new MessageChannel();
    channels.add(c);
    return c;
  };
  return {
    /** The Worker's env: its variables at once, its bindings once the runtime is up. */
    get env(): Env {
      return (runtime?.env ?? vars) as unknown as Env;
    },
    /** Settles once the runtime is up (every call waits for it by itself). */
    ready: ready.then(() => undefined),
    api: (kind: Kind, name: string, method: string, ...args: unknown[]) =>
      call(kind, name, method, args),
    /** A request to the edge, as the Worker answers it (no WebSocket upgrades: `connect`). */
    fetch: async (request: Request, peer?: string) =>
      (await (await arrived()).answer(request)) ?? edge(request, await envOf(), peer),
    /** What moves an application from here to another host (core.host/moving `departures`). */
    moving,
    /** A session token from the development issuer (POST /auth/dev-login). */
    async login(user: string): Promise<string> {
      const res = await edge(
        new Request("http://local/auth/dev-login", {
          method: "POST",
          body: JSON.stringify({ user }),
        }),
        await envOf(),
      );
      return ((await res.json()) as { token: string }).token;
    },
    /** A subscriber connection to the view hub of runtime `name` (or, `storage`, a page's
     * storage connection to it; `events`, an attached client's events): the client's end. In
     * process, unchecked (the tests' own). Frames sent before the runtime wakes wait for it. */
    connect(name: string, kind: ConnectionKind = "runtime"): Port {
      const c = channel();
      cellOf(name).then(
        (cell) => serveOn(cell, kind, c.port1),
        (e) => console.error("connect:", name, e),
      );
      return c.port2;
    },
    /** `connect` as the edge and the Durable Object let it: `token` checked, then admitted (a
     * read-only user's connection writes nothing). Rejects with the AuthError's status. */
    async connectWith(
      token: string,
      name: string,
      kind: ConnectionKind = "runtime",
    ): Promise<Port> {
      verifyToken(token, vars.AUTH_PUBLIC_KEY);
      const cell = await cellOf(name);
      const admitted = cell.admit(await forRuntime(token, name), name, kind);
      if ("status" in admitted)
        throw Object.assign(new Error(admitted.error), { status: admitted.status });
      const c = channel();
      serveOn(cell, kind, c.port1, admitted);
      return c.port2;
    },
    /** The alarms of runtimes and fragment instances: "<kind>:<name>" -> when (ms). */
    alarms: (): Record<string, number> =>
      Object.fromEntries(
        hostDb
          .exec("SELECT kind, name, at FROM alarms", [])
          .rows.map(([kind, name, at]) => [`${kind}:${name}`, Number(at)]),
      ),
    /** Fires every alarm due at `now`, as the host's timer would when it comes. */
    async runAlarms(now = Date.now()) {
      const due = hostDb.exec("SELECT kind, name FROM alarms WHERE at <= ?", [now]).rows;
      for (const [kind, name] of due)
        await ((await stubOf(kind as Kind, String(name))) as unknown as HostObject).fireAlarm();
    },
    /** An object's SQL storage ("<kind>:<name>"), as its `ctx.storage.sql` holds it; undefined for
     * an object never woken on this host. For tests that look under the cells. */
    disk(key: string): DoSqlStorage | undefined {
      const [kind, ...rest] = key.split(":") as [Kind, ...string[]];
      if (!runtime) return undefined;
      const ns = runtime.env[BINDINGS[kind].binding] as { idFromName(n: string): object };
      const driver = sql.driver(`${BINDINGS[kind].className}/${ns.idFromName(rest.join(":"))}`);
      return driver && sqlOf(driver);
    },
    /** Every object goes to sleep, as an idle Durable Object is evicted: its turn's writes
     * committed, its instance dropped; the next call wakes it from its storage. One with work in
     * flight stays awake, as on workerd. */
    sleep: () => {
      for (const c of channels) {
        c.port1.close();
        c.port2.close();
      }
      channels.clear();
      runtime?.hibernateIdle(0);
    },
    /** Stops the host: the objects go and every storage closes (kept in `data`, if given). */
    async close() {
      if (closed) return;
      closed = true;
      for (const c of channels) {
        c.port1.close();
        c.port2.close();
      }
      channels.clear();
      const closing = await ready.catch(() => undefined);
      runtime = undefined;
      await closing?.close();
      hostDb.close();
    },
  };
}
