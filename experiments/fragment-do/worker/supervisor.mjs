// PROTOTYPE (statewalker/statewalker-root#974): one generic Worker, deployed once, that runs
// fragments loaded at run time. It holds no fragment code:
//
//   FragmentDO    one object per fragment instance, named "<runtime>/<fragment>[:<key>]" (the
//                 runtime is "<owner>/<name>"). It loads its fragment's server half with ONE Worker
//                 Loader dynamic worker, code id "<fragment>@<hash>", from the Store by content
//                 hash, and runs it in its facet "instance". Keyed instances of one fragment share
//                 the code id, so the host may share the isolate.
//   AppRuntimeDO  one object per app runtime. Its one dynamic worker, code id
//                 "runtime@<repository version>", is the vendor map plus every archive of that
//                 version; its generated main import()s the archives (an archive left out is never
//                 evaluated) and runs the runtime core over them in the facet "runtime".
//   Store         the archives, by fragment id and hash, uploaded at run time. Its repository
//                 version is a counter bumped by every upload or removal of a repository archive;
//                 "loose" archives (the limits' generated variants) do not change it.
//
// Both supervisors forward `call(method, args)`, `fetch` and the alarm; when the code id changes
// they abort the facet and start it on the new code (its SQLite stays). What a facet cannot hold
// (a namespace, a loader, alarms) it reaches through entrypoints of this Worker, passed as
// ctx.exports stubs. Since one dynamic worker serves every object of its code id, its env holds
// nothing of one object: the facet's alarm names its supervisor itself (its ctx.id, given at start).
//
// Reused from experiments/dynamic-fragments/workerd/supervisor.mjs (statewalker-platform#496).

import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";
import { edge } from "@statewalker/core.edge";
import { cellEnv } from "@statewalker/core.host.workerd";
import { runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { newCatalog } from "@statewalker/core.kernel";
import vendor from "./vendor.json";

const COMPAT = "2026-11-01";
const STATIC = ["@statewalker/system.l10n", "@statewalker/system.workbench"];
const APPLICATION = {
  id: "demo",
  version: "0.0.0",
  title: "FragmentDO prototype",
  fragments: ["system.l10n", "system.workbench"],
};

// The profiles and the entrypoint an instance calls back: this Worker's own (no fragment).
const host = runtimeWorker(newCatalog([APPLICATION], []));
export const { ProfileDO, RuntimeEntrypoint } = host;

/** A namespace of this Worker as a facet holds it: `getByName(name)` answers the object's stub. */
export class Namespace extends WorkerEntrypoint {
  getByName(name) {
    return this.env[this.ctx.props.binding].getByName(name);
  }
}

/** The facets' alarms, kept by their supervisors: the facet names its supervisor. */
export class Alarms extends WorkerEntrypoint {
  set(name, at) {
    return this.env[this.ctx.props.binding].getByName(name).setAlarm(at);
  }
  delete(name) {
    return this.env[this.ctx.props.binding].getByName(name).deleteAlarm();
  }
}

/** The archives: `archive/<id>@<hash>` holds the code, `current/<id>` the hash in the repository,
 * `loose/<id>` the hash of a generated variant outside it. */
export class Store extends DurableObject {
  #bump() {
    this.ctx.storage.kv.put("version", (this.ctx.storage.kv.get("version") ?? 0) + 1);
  }
  put(manifest, code, loose = false) {
    const { id } = manifest;
    const hash = manifest.runtime.hash;
    this.ctx.storage.kv.put(`archive/${id}@${hash}`, { manifest, code });
    this.ctx.storage.kv.put(`${loose ? "loose" : "current"}/${id}`, hash);
    if (!loose) this.#bump();
    return `${id}@${hash}`;
  }
  /** Many repository archives at once: one new repository version. */
  putRepository(archives) {
    for (const { manifest, code } of archives) {
      const { id } = manifest;
      this.ctx.storage.kv.put(`archive/${id}@${manifest.runtime.hash}`, { manifest, code });
      this.ctx.storage.kv.put(`current/${id}`, manifest.runtime.hash);
    }
    this.#bump();
    return this.version();
  }
  /** Many loose archives at once (the limits' variants). */
  putLoose(archives) {
    for (const { manifest, code } of archives) this.put(manifest, code, true);
    return archives.length;
  }
  remove(id) {
    this.ctx.storage.kv.delete(`current/${id}`);
    this.#bump();
    return this.version();
  }
  version() {
    return this.ctx.storage.kv.get("version") ?? 0;
  }
  /** The repository's archives: what the runtime's code holds. */
  repository() {
    const out = [];
    for (const [k, hash] of this.ctx.storage.kv.list({ prefix: "current/" })) {
      const id = k.slice("current/".length);
      out.push(this.ctx.storage.kv.get(`archive/${id}@${hash}`));
    }
    return { version: this.version(), archives: out };
  }
  /** The archive an instance of `id` runs: the repository's, else a loose one. */
  hashOf(id) {
    return this.ctx.storage.kv.get(`current/${id}`) ?? this.ctx.storage.kv.get(`loose/${id}`);
  }
  get(id, hash) {
    return this.ctx.storage.kv.get(`archive/${id}@${hash}`);
  }
}

const store = (env) => env.STORE.getByName("store");
const fileOf = (m) => `fragment.${m.id}.${m.runtime.hash}.js`;

/** The facet's main starts with this: its storage's alarms go to its supervisor. */
const PRELUDE = `
import { DurableObject } from "cloudflare:workers";
const facetCtx = (ctx, alarms) => {
  const bind = (t, over) => new Proxy(t, { get(t, k) { if (k in over) return over[k];
    const v = Reflect.get(t, k); return typeof v === "function" ? v.bind(t) : v; } });
  const name = () => ctx.id?.name;
  const storage = bind(ctx.storage, { setAlarm: (at) => alarms.set(name(), Number(at)),
    deleteAlarm: () => alarms.delete(name()), getAlarm: async () => null });
  return bind(ctx, { storage });
};
const supervised = (Base) => class extends Base {
  constructor(ctx, env) {
    super(ctx, env);
    Object.defineProperty(this, "ctx", { value: facetCtx(ctx, env.ALARMS), configurable: true });
  }
};
`;

/** The runtime's code: the vendor map, the repository's archives, a main that imports them. */
function runtimeCode(archives) {
  const main = `${PRELUDE}
import { newCatalog } from "@statewalker/core.kernel";
import { runtimeWorker } from "@statewalker/core.host.workerd/worker";
${STATIC.map((s, i) => `import s${i} from "${s}";`).join("\n")}
const loaded = await Promise.all([${archives
    .map((a) => `import("./${fileOf(a.manifest)}")`)
    .join(", ")}]);
const catalog = newCatalog([${JSON.stringify(APPLICATION)}],
  [${STATIC.map((_, i) => `s${i}`).join(", ")}, ...loaded.map((m) => m.default)]);
export const AppRuntimeDO = supervised(runtimeWorker(catalog).AppRuntimeDO);
`;
  return {
    compatibilityDate: COMPAT,
    mainModule: "main.js",
    modules: {
      ...vendor.modules,
      ...Object.fromEntries(archives.map((a) => [fileOf(a.manifest), a.code])),
      "main.js": main,
    },
  };
}

/** An instance's code: the vendor map, its archive, and FragmentDO over it. */
function fragmentCode(archive) {
  const main = `${PRELUDE}
import { fragmentWorker } from "@statewalker/core.host.workerd/worker";
import fragment from "./${fileOf(archive.manifest)}";
export const FragmentDO = supervised(fragmentWorker(fragment).FragmentDO);
`;
  return {
    compatibilityDate: COMPAT,
    mainModule: "main.js",
    modules: {
      ...vendor.modules,
      [fileOf(archive.manifest)]: archive.code,
      "main.js": main,
    },
  };
}

/** What both supervisors share: the facet on the current code, restarted when it changes. */
class Supervisor extends DurableObject {
  #running; // the code id the facet runs
  #starts = 0;
  #loaded = new Set(); // the code ids this object loaded since it woke

  async facet() {
    const id = await this.codeId();
    if (this.#running !== undefined && this.#running !== id) {
      this.ctx.facets.abort(this.facetName, new Error("new code"));
      this.#loaded.delete(this.#running);
    }
    this.#running = id;
    return this.ctx.facets.get(this.facetName, async () => {
      this.#starts++;
      const code = await this.code();
      this.#loaded.add(id);
      const worker = this.env.LOADER.get(id, () => ({ ...code, env: this.facetEnv() }));
      return { class: worker.getDurableObjectClass(this.className), id: this.ctx.id };
    });
  }

  async call(method, args = []) {
    return (await this.facet()).call(method, args);
  }
  async fetch(request) {
    return (await this.facet()).fetch(request);
  }
  setAlarm(at) {
    return this.ctx.storage.setAlarm(at);
  }
  deleteAlarm() {
    return this.ctx.storage.deleteAlarm();
  }
  /** The facet's alarm, as its `call("alarm")`: workerd answers no `alarm()` over a facet's stub. */
  async alarm() {
    try {
      return await (await this.facet()).call("alarm", []);
    } catch (e) {
      console.error(`${this.ctx.id.name}: the facet's alarm failed:`, e?.stack ?? e);
      throw e;
    }
  }
  /** What the facet runs, how often it started, the dynamic workers this object holds. */
  async supervision() {
    return {
      node: this.env.NODE_ID ?? null,
      code: this.#running ?? null,
      starts: this.#starts,
      workers: [...this.#loaded],
      alarm: await this.ctx.storage.getAlarm(),
    };
  }

  facetEnv() {
    const e = this.ctx.exports;
    // the Worker's variables (text) pass as they are; its bindings as RPC stubs
    const vars = Object.fromEntries(
      Object.entries(this.env).filter(([, v]) => typeof v === "string"),
    );
    return {
      ...vars,
      ALARMS: e.Alarms({ props: { binding: this.binding } }),
      RUNTIME: e.Namespace({ props: { binding: "RUNTIME" } }),
      FRAGMENT: e.Namespace({ props: { binding: "FRAGMENT" } }),
      PROFILE: e.Namespace({ props: { binding: "PROFILE" } }),
      INSTANCE: e.Namespace({ props: { binding: "FRAGMENT" } }),
      RUNTIME_SERVICE: e.RuntimeEntrypoint({}),
    };
  }
}

export class AppRuntimeDO extends Supervisor {
  facetName = "runtime";
  className = "AppRuntimeDO";
  binding = "RUNTIME";
  async codeId() {
    return `runtime@${await store(this.env).version()}`;
  }
  async code() {
    return runtimeCode((await store(this.env).repository()).archives);
  }
}

export class FragmentDO extends Supervisor {
  facetName = "instance";
  className = "FragmentDO";
  binding = "FRAGMENT";
  /** "<owner>/<runtime>/<fragment id>[:key]" -> the fragment id. */
  get fragmentId() {
    return this.ctx.id.name.split("/")[2].split(":")[0];
  }
  async codeId() {
    const hash = await store(this.env).hashOf(this.fragmentId);
    if (!hash) throw new Error(`No fragment "${this.fragmentId}" in the store`);
    return `${this.fragmentId}@${hash}`;
  }
  async code() {
    const id = this.fragmentId;
    const archive = await store(this.env).get(id, await store(this.env).hashOf(id));
    if (!archive) throw new Error(`No fragment "${id}" in the store`);
    return fragmentCode(archive);
  }
}

// ---- probes for the limits (development only) ---------------------------------------------------

const PROBE_CODE = (i) => ({
  compatibilityDate: COMPAT,
  mainModule: "main.js",
  modules: {
    "main.js": `import { WorkerEntrypoint } from "cloudflare:workers";
const N = ${i};
export default class extends WorkerEntrypoint {
  async ping(ms) { await new Promise((r) => setTimeout(r, ms)); return N; }
}`,
  },
});

/** k distinct dynamic workers called at once, each waiting `ms`: what is in flight together. */
async function fanout(loader, k, ms, tag) {
  const t0 = Date.now();
  const results = await Promise.allSettled(
    Array.from({ length: k }, (_, i) =>
      loader
        .get(`probe-${tag}-${i}`, () => PROBE_CODE(i))
        .getEntrypoint()
        .ping(ms),
    ),
  );
  const failed = results.filter((r) => r.status === "rejected");
  return {
    k,
    ok: results.length - failed.length,
    failed: failed.length,
    firstError: failed[0] ? String(failed[0].reason?.message ?? failed[0].reason) : null,
    ms: Date.now() - t0,
  };
}

/** One object that fans out to k dynamic workers. */
export class Probe extends DurableObject {
  fanout(k, ms, tag) {
    return fanout(this.env.LOADER, k, ms, tag);
  }
}

const instanceName = (runtime, fragment, key) =>
  `${runtime}/${fragment}${key !== undefined ? `:${key}` : ""}`;

const invoke = (env, runtime, { fragment, key, method, args = [] }) =>
  env.FRAGMENT.getByName(instanceName(runtime, fragment, key)).call("invoke", [
    runtime,
    fragment,
    method,
    args,
    undefined,
    ...(key !== undefined ? [key] : []),
  ]);

const pct = (sorted, p) =>
  sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] : null;

/** Calls each item once, `concurrency` at a time: the latencies and the first failure. */
// ---- the alternative: a fragment as a plain Dynamic Worker (no Durable Object, no facet) --------
//
// The fragment's server half runs in a stateless Worker Loader entrypoint, code id
// "dw:<fragment>@<hash>", called from this Worker's fetch. Its kv is the isolate's memory, one Map
// per key: a Dynamic Worker has no storage of its own, so its state would have to live elsewhere
// (a Durable Object, D1, R2). Keyed instances are keys inside the one worker, not more workers.
// For the resource comparison with the FragmentDO+facet pairs only.

const dwCode = (archive) => ({
  compatibilityDate: COMPAT,
  mainModule: "main.js",
  modules: {
    ...vendor.modules,
    [fileOf(archive.manifest)]: archive.code,
    "main.js": `import { WorkerEntrypoint } from "cloudflare:workers";
import fragment from "./${fileOf(archive.manifest)}";
const stores = new Map();
const kvOf = (key) => {
  let m = stores.get(key);
  if (!m) stores.set(key, (m = new Map()));
  return { get: (k) => m.get(k), put: (k, v) => void m.set(k, v), delete: (k) => m.delete(k),
    list: () => [...m.entries()] };
};
export default class extends WorkerEntrypoint {
  invoke(method, args = [], key) {
    const fn = fragment.server?.[method];
    if (typeof fn !== "function") throw new Error(\`no server method \${method}\`);
    const ctx = { kv: kvOf(key ?? ""), appRuntime: "dw", ...(key !== undefined ? { key } : {}),
      alarm: { set() {}, delete() {} }, envelope: {} };
    return fn(ctx, ...args);
  }
}
`,
  },
});

async function dwInvoke(env, { fragment, key, method, args = [] }) {
  const hash = await store(env).hashOf(fragment);
  if (!hash) throw new Error(`No fragment "${fragment}" in the store`);
  const worker = env.LOADER.get(`dw:${fragment}@${hash}`, async () =>
    dwCode(await store(env).get(fragment, hash)),
  );
  return worker.getEntrypoint().invoke(method, args, key);
}

async function burst(env, runtime, items, concurrency, dw = false) {
  const lat = [];
  let next = 0;
  let failed = 0;
  let firstError = null;
  let firstErrorAt = null;
  const t0 = Date.now();
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      const t = Date.now();
      try {
        await (dw ? dwInvoke(env, items[i]) : invoke(env, runtime, items[i]));
        lat.push(Date.now() - t);
      } catch (e) {
        failed++;
        if (firstError === null) {
          firstError = String(e?.message ?? e).slice(0, 300);
          firstErrorAt = i;
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  lat.sort((a, b) => a - b);
  return {
    n: items.length,
    ok: lat.length,
    failed,
    firstError,
    firstErrorAt,
    ms: Date.now() - t0,
    p50: pct(lat, 0.5),
    p99: pct(lat, 0.99),
    max: lat.at(-1) ?? null,
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const body = () => request.json();
    try {
      // the prototype's admin routes (no auth: development only)
      if (url.pathname === "/admin/fragments" && request.method === "PUT") {
        const { manifest, code, loose } = await body();
        return Response.json(await store(env).put(manifest, code, loose));
      }
      if (url.pathname === "/admin/fragments/repository")
        return Response.json(await store(env).putRepository(await body()));
      if (url.pathname === "/admin/fragments/loose")
        return Response.json(await store(env).putLoose(await body()));
      if (url.pathname === "/admin/fragments" && request.method === "DELETE")
        return Response.json(await store(env).remove(url.searchParams.get("id")));
      if (url.pathname === "/admin/supervision") {
        const [kind, ...name] = url.searchParams.get("name").split("|");
        const ns = kind === "runtime" ? env.RUNTIME : env.FRAGMENT;
        return Response.json(await ns.getByName(name.join("|")).supervision());
      }
      if (url.pathname === "/admin/where") {
        // the cluster runs: which node runs each object, on which code
        const { names } = await body();
        const out = await Promise.all(
          names.map((n) =>
            env.FRAGMENT.getByName(n)
              .supervision()
              .then((s) => ({ name: n, node: s.node, code: s.code }))
              .catch((e) => ({ name: n, error: String(e?.message ?? e).slice(0, 200) })),
          ),
        );
        return Response.json({ via: env.NODE_ID ?? null, out });
      }
      if (url.pathname === "/admin/invoke") {
        const { runtime, ...item } = await body();
        return Response.json({ value: await invoke(env, runtime, item) });
      }
      if (url.pathname === "/admin/burst") {
        const { runtime, items, concurrency = 32, dw = false } = await body();
        return Response.json(await burst(env, runtime, items, concurrency, dw));
      }
      if (url.pathname === "/admin/parallel") {
        // each item at once; each one's wall time, and the whole
        const { runtime, items } = await body();
        const t0 = Date.now();
        const each = await Promise.all(
          items.map(async (item) => {
            const t = Date.now();
            await invoke(env, runtime, item);
            return Date.now() - t;
          }),
        );
        return Response.json({ each, ms: Date.now() - t0 });
      }
      if (url.pathname === "/admin/fanout") {
        const { k, ms = 200, where = "object", tag = "t" } = await body();
        return Response.json(
          where === "object"
            ? await env.PROBE.getByName(`probe-${tag}`).fanout(k, ms, tag)
            : await fanout(env.LOADER, k, ms, tag),
        );
      }
    } catch (e) {
      return Response.json({ error: String(e?.stack ?? e) }, { status: 500 });
    }
    return edge(request, cellEnv(env));
  },
};
