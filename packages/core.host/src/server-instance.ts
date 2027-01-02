// A fragment's server part on its own, for its tests (statewalker/statewalker-root#1027): its
// methods called with a context whose stored state (`ctx.state`) is opened over an in-memory store
// seeded with `stored`, as the instance's kv holds it (plain JSON by key, the format every
// fragment wrote before `state`). A test seeds what an existing instance holds and checks the
// methods read it unchanged. Only `state`, `emit`, `appRuntime`, `envelope`, `alarm` (its
// time is kept, nothing comes) and `access` (every URI readable) are given; any other member of the context throws when used.

import {
  type Kv,
  openState,
  type ServerContext,
  type ServerMethods,
  stateDeclarationOf,
} from "@statewalker/core.sdk";

/** An in-memory kv: JSON values by key, listed in key order. */
function memoryKv(stored: Record<string, unknown>): Kv & { data: Map<string, string> } {
  const data = new Map(Object.entries(stored).map(([k, v]) => [k, JSON.stringify(v)]));
  const parse = (k: string) => {
    const v = data.get(k);
    return v === undefined ? undefined : JSON.parse(v);
  };
  return {
    data,
    get: (k) => parse(k),
    put: (k, v) => void data.set(k, JSON.stringify(v)),
    delete: (k) => void data.delete(k),
    list: (prefix = "") =>
      [...data.keys()]
        .filter((k) => k.startsWith(prefix))
        .sort()
        .map((k) => [k, parse(k)]),
  };
}

/** The server part `server` on its own, its stored state seeded with `stored`. */
export function serverInstance<S extends ServerMethods>(
  server: S,
  stored: Record<string, unknown> = {},
  { appRuntime = "test/test", key }: { appRuntime?: string; key?: string } = {},
) {
  const kv = memoryKv(stored);
  const events: unknown[] = [];
  let alarm: number | undefined;
  const given: Partial<ServerContext<never>> = {
    state: openState(kv, stateDeclarationOf(server)) as never,
    appRuntime,
    ...(key !== undefined ? { key } : {}),
    envelope: { appRuntime },
    access: {
      check: async (uris) => Object.fromEntries(uris.map((u) => [u, "admin" as const])),
    },
    emit: (event) => void events.push(event),
    alarm: {
      set: (at) => {
        alarm = at;
      },
      delete: () => {
        alarm = undefined;
      },
    },
    used: () => {},
  };
  const ctx = new Proxy(given, {
    get(target, name) {
      if (name in target) return target[name as keyof typeof target];
      if (typeof name === "symbol" || name === "then") return undefined;
      return new Proxy(() => {}, {
        get: () => {
          throw new Error(`serverInstance: ctx.${name} is not given`);
        },
        apply: () => {
          throw new Error(`serverInstance: ctx.${name} is not given`);
        },
      });
    },
  }) as ServerContext<never>;
  return {
    /** The context its methods get. */
    ctx,
    /** Calls server method `method` with the context. */
    call: async (method: keyof S & string, ...args: unknown[]): Promise<unknown> => {
      const fn = server[method];
      if (typeof fn !== "function") throw new Error(`No server method "${method}"`);
      return fn(ctx, ...args);
    },
    /** What the instance stores now, by key, as the kv holds it. */
    stored: (): Record<string, unknown> =>
      Object.fromEntries([...kv.data].map(([k, v]) => [k, JSON.parse(v)])),
    /** The events its methods sent (`ctx.emit`). */
    events,
    /** When its alarm is set to come; undefined: it is not set. */
    alarm: () => alarm,
  };
}
