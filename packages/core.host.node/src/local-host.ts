// PROTOTYPE: the cells in one Node process, for fast runs and tests. Same env shape as the Worker
// (RUNTIME / FRAGMENT / PROFILE namespaces with getByName(name).call(method, args)); every call
// clones its arguments and result, as RPC does. Each object's storage is a stand-in for a Durable
// Object's (@statewalker/db-sqlite-do/fake: node:sqlite with DO's limits); `sleep()` drops every
// live cell and keeps the storages. `connect(runtime)` is a subscriber connection to a runtime's
// view hub over a MessageChannel; `sleep()` closes them, as eviction closes a Durable Object's
// sockets. `fetch(request)` is the edge (@statewalker/core.edge), as the Worker answers it; `debug` serves its
// debug routes. `api` calls a Durable Object directly (the tests' inspection), and like every
// host answers only the methods its kind lists (core.app-runtime rpc.ts). The alarms of runtimes (their
// removal window, runtime-cell.ts) and of fragment instances (`ctx.alarm`) are kept here: `alarms()`
// lists them, `runAlarms()` fires those due. A fragment instance's alarm also fires by itself, on a
// timer, as a Durable Object's does (a run's timer in the FSM engine, statewalker-root#785); a
// runtime's removal window, days long, fires only through `runAlarms()`.

import { hex, verifyToken } from "@statewalker/core.access";
import type { Env, Port } from "@statewalker/core.app-runtime";
import {
  type AlarmPort,
  type ConnectionKind,
  dispatch,
  FragmentCell,
  type Kind,
  ProfileCell,
  RuntimeCell,
} from "@statewalker/core.app-runtime";
import { edge } from "@statewalker/core.edge";
import type { Catalog, HostBindings } from "@statewalker/core.kernel";
import type { DoSqlStorage } from "@statewalker/db-sqlite-do";
import { newFakeDoStorage } from "@statewalker/db-sqlite-do/fake";
import { generateKeypair } from "@statewalker/webrun-biscuit";

export type { Kind };

interface Stub {
  call(method: string, args?: unknown[]): Promise<unknown>;
  fetch(request: Request): Promise<Response>;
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

export function localHost(
  catalog: Catalog,
  {
    debug = false,
    storage = () => newFakeDoStorage(),
    env: extra = {},
    bindings = {},
  }: {
    debug?: boolean;
    /** Each object's storage, by "<kind>:<name>": in memory by default; `serve node` keeps them
     * in files (@statewalker/devkit.app-shell.node `fileDoStorages`), so a restart keeps profiles, mounts and runtimes. */
    storage?: (key: string) => DoSqlStorage;
    /** More of the Worker's variables (RUNTIME_REMOVAL_DAYS). */
    env?: Record<string, string>;
    /** The host's bindings, given to the fragments that declare them (statewalker-platform#413):
     * none by default, as the in-process host has no Worker Loader of its own. */
    bindings?: HostBindings;
  } = {},
) {
  const disks = new Map<string, DoSqlStorage>();
  const storageOf = storage;
  const live = new Map<string, object>();
  /** "<kind>:<name>" -> when its alarm fires (ms) */
  const alarms = new Map<string, number>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const fire = async (key: string) => {
    alarms.delete(key);
    const [kind, ...name] = key.split(":") as [Kind, ...string[]];
    await kinds[kind as "runtime" | "fragment"].getByName(name.join(":")).call("alarm");
  };
  const alarmsOf = (kind: Kind, name: string): AlarmPort => {
    const key = `${kind}:${name}`;
    const clear = () => {
      clearTimeout(timers.get(key));
      timers.delete(key);
    };
    return {
      set: (at) => {
        alarms.set(key, at);
        clear();
        if (kind !== "fragment") return;
        const timer = setTimeout(
          () => {
            timers.delete(key);
            if (alarms.get(key) === at) fire(key).catch((e) => console.error("alarm:", key, e));
          },
          Math.min(Math.max(at - Date.now(), 0), 2 ** 31 - 1),
        );
        timer.unref?.();
        timers.set(key, timer);
      },
      delete: () => {
        alarms.delete(key);
        clear();
      },
    };
  };
  const newRuntime = (storage: DoSqlStorage, name: string) =>
    new RuntimeCell(storage, env, catalog, alarmsOf("runtime", name));
  const channels = new Set<MessageChannel>();
  const namespace = (kind: Kind, make: (storage: DoSqlStorage, name: string) => object) => ({
    getByName: (name: string): Stub => ({
      async call(method, args = []) {
        const key = `${kind}:${name}`;
        let storage = disks.get(key);
        if (!storage) {
          storage = storageOf(key);
          disks.set(key, storage);
        }
        let cell = live.get(key);
        if (!cell) {
          cell = make(storage, name);
          live.set(key, cell);
        }
        return structuredClone(await dispatch(kind, cell, method, structuredClone(args)));
      },
      fetch: async () => new Response("no fetch in process", { status: 501 }),
    }),
  });
  const kinds = {
    runtime: namespace("runtime", newRuntime),
    fragment: namespace(
      "fragment",
      (storage, name) =>
        new FragmentCell(storage, catalog, env.RUNTIME, alarmsOf("fragment", name), bindings),
    ),
    profile: namespace("profile", (storage) => new ProfileCell(storage)),
  };
  const keys = generateKeypair();
  const env = {
    RUNTIME: kinds.runtime,
    FRAGMENT: kinds.fragment,
    PROFILE: kinds.profile,
    DEBUG_API: debug ? "1" : undefined,
    AUTH_PUBLIC_KEY: hex(keys.publicKey),
    AUTH_SECRET_KEY: hex(keys.secretKey),
    AUTH_DEV: "1",
    ...extra,
  } as unknown as Env;
  const cellOf = (name: string) => {
    const key = `runtime:${name}`;
    const storage = disks.get(key) ?? storageOf(key);
    disks.set(key, storage);
    const cell = (live.get(key) as RuntimeCell | undefined) ?? newRuntime(storage, name);
    live.set(key, cell);
    return cell;
  };
  const channel = () => {
    const c = new MessageChannel();
    channels.add(c);
    return c;
  };
  return {
    env,
    api: (kind: Kind, name: string, method: string, ...args: unknown[]) =>
      kinds[kind].getByName(name).call(method, args),
    /** A request to the edge, as the Worker answers it (no WebSocket upgrades: `connect`). */
    fetch: (request: Request, peer?: string) => edge(request, env, peer),
    /** A session token from the development issuer (POST /auth/dev-login). */
    async login(user: string): Promise<string> {
      const res = await edge(
        new Request("http://local/auth/dev-login", {
          method: "POST",
          body: JSON.stringify({ user }),
        }),
        env,
      );
      return ((await res.json()) as { token: string }).token;
    },
    /** A subscriber connection to the view hub of runtime `name` (or, `storage`, a page's
     * storage connection to it; `events`, an attached client's events): the client's end. In
     * process, unchecked (the tests' own). */
    connect(name: string, kind: ConnectionKind = "runtime"): Port {
      const c = channel();
      serveOn(cellOf(name), kind, c.port1);
      return c.port2;
    },
    /** `connect` as the edge and the Durable Object let it: `token` checked, then admitted (a
     * read-only user's connection writes nothing). Rejects with the AuthError's status. */
    async connectWith(
      token: string,
      name: string,
      kind: ConnectionKind = "runtime",
    ): Promise<Port> {
      verifyToken(token, env.AUTH_PUBLIC_KEY);
      const cell = cellOf(name);
      const admitted = cell.admit(token, name, kind);
      if ("status" in admitted)
        throw Object.assign(new Error(admitted.error), { status: admitted.status });
      const c = channel();
      serveOn(cell, kind, c.port1, admitted);
      return c.port2;
    },
    /** The alarms of runtimes and fragment instances: "<kind>:<name>" -> when (ms). */
    alarms: () => Object.fromEntries(alarms),
    /** Fires every alarm due at `now`, as the host's timer would. */
    async runAlarms(now = Date.now()) {
      for (const [key, at] of [...alarms])
        if (at <= now) {
          clearTimeout(timers.get(key));
          timers.delete(key);
          await fire(key);
        }
    },
    sleep: () => {
      for (const c of channels) {
        c.port1.close();
        c.port2.close();
      }
      channels.clear();
      live.clear();
    },
  };
}
