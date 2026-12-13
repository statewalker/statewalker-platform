// PROTOTYPE: the cells in one Node process, for fast runs and tests. Same env shape as the Worker
// (RUNTIME / FRAGMENT / PROFILE namespaces with getByName(name).call(method, args)); every call
// clones its arguments and result, as RPC does. Each object's storage is a stand-in for a Durable
// Object's (@statewalker/db-sqlite-do/fake: node:sqlite with DO's limits); `sleep()` drops every
// live cell and keeps the storages. `connect(runtime)` is a subscriber connection to a runtime's
// view hub over a MessageChannel; `sleep()` closes them, as eviction closes a Durable Object's
// sockets.

import type { DoSqlStorage } from "@statewalker/db-sqlite-do";
import { newFakeDoStorage } from "@statewalker/db-sqlite-do/fake";
import type { CellNamespace, Env } from "../cells/env.ts";
import { FragmentCell } from "../cells/fragment-cell.ts";
import { ProfileCell } from "../cells/profile-cell.ts";
import { RuntimeCell } from "../cells/runtime-cell.ts";
import type { Catalog } from "../model/catalog.ts";
import type { Port } from "../views/runtime-views.ts";

export type Kind = "runtime" | "fragment" | "profile";

export function localHost(catalog: Catalog) {
  const disks = new Map<string, DoSqlStorage>();
  const live = new Map<string, object>();
  const channels = new Set<MessageChannel>();
  const namespace = (kind: Kind, make: (storage: DoSqlStorage) => object): CellNamespace => ({
    getByName: (name) => ({
      async call(method, args = []) {
        const key = `${kind}:${name}`;
        let storage = disks.get(key);
        if (!storage) {
          storage = newFakeDoStorage();
          disks.set(key, storage);
        }
        let cell = live.get(key);
        if (!cell) {
          cell = make(storage);
          live.set(key, cell);
        }
        const fn = (cell as Record<string, unknown>)[method];
        if (typeof fn !== "function") throw new Error(`No method "${method}"`);
        return structuredClone(await fn.apply(cell, structuredClone(args)));
      },
      fetch: async () => new Response("no fetch in process", { status: 501 }),
    }),
  });
  const env: Env = {
    RUNTIME: namespace("runtime", (storage) => new RuntimeCell(storage, env, catalog)),
    FRAGMENT: namespace("fragment", (storage) => new FragmentCell(storage, catalog)),
    PROFILE: namespace("profile", (storage) => new ProfileCell(storage)),
  };
  const kinds: Record<Kind, CellNamespace> = {
    runtime: env.RUNTIME,
    fragment: env.FRAGMENT,
    profile: env.PROFILE,
  };
  return {
    env,
    api: (kind: Kind, name: string, method: string, ...args: unknown[]) =>
      kinds[kind].getByName(name).call(method, args),
    /** A subscriber connection to the view hub of runtime `name` (or, `storage`, a page's
     * storage connection to it): the client's end. */
    connect(name: string, kind: "runtime" | "storage" = "runtime"): Port {
      const key = `runtime:${name}`;
      const storage = disks.get(key) ?? newFakeDoStorage();
      disks.set(key, storage);
      const cell =
        (live.get(key) as RuntimeCell | undefined) ?? new RuntimeCell(storage, env, catalog);
      live.set(key, cell);
      const channel = new MessageChannel();
      channels.add(channel);
      if (kind === "storage") cell.serveStorage(channel.port1 as never);
      else cell.serve(channel.port1);
      return channel.port2;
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
