// PROTOTYPE: the cells in one Node process, for fast runs and tests. Same env shape as the Worker
// (RUNTIME / FRAGMENT / PROFILE namespaces with getByName(name).call(method, args)); every call
// clones its arguments and result, as RPC does. Each object's storage is a stand-in for a Durable
// Object's (@statewalker/db-sqlite-do/fake: node:sqlite with DO's limits); `sleep()` drops every
// live cell and keeps the storages.

import type { DoSqlStorage } from "@statewalker/db-sqlite-do";
import { newFakeDoStorage } from "@statewalker/db-sqlite-do/fake";
import type { CellNamespace, Env } from "../cells/env.ts";
import { FragmentCell } from "../cells/fragment-cell.ts";
import { ProfileCell } from "../cells/profile-cell.ts";
import { RuntimeCell } from "../cells/runtime-cell.ts";
import type { Catalog } from "../model/catalog.ts";

export type Kind = "runtime" | "fragment" | "profile";

export function localHost(catalog: Catalog) {
  const disks = new Map<string, DoSqlStorage>();
  const live = new Map<string, object>();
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
    sleep: () => live.clear(),
  };
}
