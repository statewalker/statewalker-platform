// PROTOTYPE: the cells in one Node process, for fast runs. Same env shape as the Worker
// (RUNTIME / FRAGMENT / PROFILE namespaces with getByName(name).call(method, args)); every call
// clones its arguments and result, as RPC does; `sleep()` drops every live cell and keeps storage.
import { FragmentCell } from "./fragment.js";
import { memoryKv } from "./kv.js";
import { ProfileCell } from "./profile.js";
import { RuntimeCell } from "./runtime.js";

export function localHost(catalog) {
  const disks = new Map();
  const live = new Map();
  const env = {};
  const namespace = (kind, make) => ({
    getByName: (name) => ({
      async call(method, args = []) {
        const key = `${kind}:${name}`;
        if (!disks.has(key)) disks.set(key, new Map());
        if (!live.has(key)) live.set(key, make(memoryKv(disks.get(key))));
        const cell = live.get(key);
        if (typeof cell[method] !== "function") throw new Error(`No method "${method}"`);
        return structuredClone(await cell[method](...structuredClone(args)));
      },
    }),
  });
  env.RUNTIME = namespace("runtime", (kv) => new RuntimeCell(kv, env, catalog));
  env.FRAGMENT = namespace("fragment", (kv) => new FragmentCell(kv, env, catalog));
  env.PROFILE = namespace("profile", (kv) => new ProfileCell(kv));
  const kinds = { runtime: env.RUNTIME, fragment: env.FRAGMENT, profile: env.PROFILE };
  return {
    env,
    api: (kind, name, method, ...args) => kinds[kind].getByName(name).call(method, args),
    sleep: () => live.clear(),
  };
}
