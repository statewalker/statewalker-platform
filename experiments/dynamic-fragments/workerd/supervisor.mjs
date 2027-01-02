// PROTOTYPE (experiment b): the app runtime's Worker as SUPERVISORS. This Worker is deployed once
// and holds no fragment code, not even the runtime core: the edge and the profiles stay here, and
//
//   AppRuntimeDO  one per app runtime, a supervisor: it runs the runtime core (RuntimeCell) and
//                 the runtime halves of every fragment in the host's catalog as ONE Worker Loader
//                 dynamic worker, in a Durable Object facet "runtime". The fragments still share
//                 one isolate, so their adapters call each other in process.
//   FragmentDO    one per (app runtime, fragment), a supervisor: it runs that fragment's server
//                 half (fragmentWorker) as a dynamic worker in its facet "instance".
//   Store         the fragment archives (fragment.json + runtime half), uploaded at run time.
//
// When the store changes, each supervisor sees a new code id at its next call, aborts its facet and
// starts it again on the new code: the facet's SQLite database stays (probe.sh). No rebuild, no
// redeploy, no restart of workerd.
//
// What a facet cannot have, and what it gets instead (probe.sh):
//   - a Durable Object namespace or a Worker Loader in its env (not serializable): RPC entrypoints
//     of this Worker (`Namespace`, `RuntimeEntrypoint`), passed as ctx.exports stubs;
//   - alarms ("Facets currently cannot set alarms"): the facet's storage is wrapped so that
//     setAlarm/deleteAlarm go to its supervisor (`Alarms`), whose own alarm() calls the facet's.

import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";
import { edge } from "@statewalker/core.app-runtime/edge";
import { cellEnv } from "@statewalker/core.host.workerd";
import { runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { newCatalog } from "@statewalker/core.kernel";
import vendor from "./vendor.json";

const COMPAT = "2026-11-01";
const STATIC = ["@statewalker/system.l10n", "@statewalker/system.workbench"];
const APPLICATION = {
  id: "demo",
  version: "0.0.0",
  title: "Dynamic fragments demo",
  fragments: ["system.l10n", "system.workbench"],
};

// The profiles, the entrypoint a fragment's instance calls back, and the edge: the static Worker's
// own, from an empty catalog (no fragment is needed for them).
const host = runtimeWorker(newCatalog([APPLICATION], []));
export const { ProfileDO, RuntimeEntrypoint } = host;

/** A Durable Object namespace of this Worker as a facet can hold it: `getByName(name)` answers the
 * object's stub, on which the facet pipelines `.call(method, args)`. */
export class Namespace extends WorkerEntrypoint {
  getByName(name) {
    return this.env[this.ctx.props.binding].getByName(name);
  }
}

/** A facet's alarm, kept by its supervisor (props: the supervisor's binding and name). */
export class Alarms extends WorkerEntrypoint {
  set(at) {
    return this.env[this.ctx.props.binding].getByName(this.ctx.props.name).setAlarm(at);
  }
  delete() {
    return this.env[this.ctx.props.binding].getByName(this.ctx.props.name).deleteAlarm();
  }
}

/** The fragment archives: fragment.json and the runtime half's code, by fragment id. */
export class Store extends DurableObject {
  put(manifest, code) {
    this.ctx.storage.kv.put(`fragment/${manifest.id}`, { manifest, code });
    this.ctx.storage.kv.put("version", (this.ctx.storage.kv.get("version") ?? 0) + 1);
    return this.version();
  }
  remove(id) {
    this.ctx.storage.kv.delete(`fragment/${id}`);
    this.ctx.storage.kv.put("version", (this.ctx.storage.kv.get("version") ?? 0) + 1);
    return this.version();
  }
  /** The code id of the catalog: the archives' hashes. */
  version() {
    return this.list()
      .map((a) => `${a.manifest.id}@${a.manifest.runtime.hash}`)
      .join(",");
  }
  list() {
    return [...this.ctx.storage.kv.list({ prefix: "fragment/" })].map(([, v]) => v);
  }
  get(id) {
    return this.ctx.storage.kv.get(`fragment/${id}`);
  }
}

const store = (env) => env.STORE.getByName("store");
const fileOf = (m) => `fragment.${m.id}.${m.runtime.hash}.js`;

/** The facet's generated main: its storage's alarms go to the supervisor. */
const PRELUDE = `
import { DurableObject } from "cloudflare:workers";
const facetCtx = (ctx, alarms) => {
  const bind = (t, over) => new Proxy(t, { get(t, k) { if (k in over) return over[k];
    const v = Reflect.get(t, k); return typeof v === "function" ? v.bind(t) : v; } });
  const storage = bind(ctx.storage, { setAlarm: (at) => alarms.set(Number(at)), deleteAlarm: () => alarms.delete(),
    getAlarm: async () => null });
  return bind(ctx, { storage });
};
// the base class wants the real state; the shells read this.ctx when they set an alarm, so the
// wrapped one replaces it once constructed
const supervised = (Base) => class extends Base {
  constructor(ctx, env) {
    super(ctx, env);
    Object.defineProperty(this, "ctx", { value: facetCtx(ctx, env.ALARMS), configurable: true });
  }
};
`;

/** The runtime's code: the vendor map, every archive, and a main exporting AppRuntimeDO. */
function runtimeCode(archives) {
  const imports = archives.map((a, i) => `import f${i} from "./${fileOf(a.manifest)}";`);
  const main = `${PRELUDE}
import { newCatalog } from "@statewalker/core.kernel";
import { runtimeWorker } from "@statewalker/core.host.workerd/worker";
${STATIC.map((s, i) => `import s${i} from "${s}";`).join("\n")}
${imports.join("\n")}
const catalog = newCatalog([${JSON.stringify(APPLICATION)}],
  [${[...STATIC.map((_, i) => `s${i}`), ...archives.map((_, i) => `f${i}`)].join(", ")}]);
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

/** A fragment instance's code: the vendor map, its archive (or a vendor fragment), FragmentDO. */
function fragmentCode(archive, staticSpecifier) {
  const from = archive ? `./${fileOf(archive.manifest)}` : staticSpecifier;
  const main = `${PRELUDE}
import { fragmentWorker } from "@statewalker/core.host.workerd/worker";
import fragment from "${from}";
export const FragmentDO = supervised(fragmentWorker(fragment).FragmentDO);
`;
  return {
    compatibilityDate: COMPAT,
    mainModule: "main.js",
    modules: {
      ...vendor.modules,
      ...(archive ? { [fileOf(archive.manifest)]: archive.code } : {}),
      "main.js": main,
    },
  };
}

/** What both supervisors share: the facet on the current code, restarted when the code changes. */
class Supervisor extends DurableObject {
  #running; // the code id the facet runs
  #starts = 0;

  async facet() {
    const id = await this.codeId();
    if (this.#running !== undefined && this.#running !== id) {
      this.ctx.facets.abort(this.facetName, new Error("new code"));
    }
    this.#running = id;
    return this.ctx.facets.get(this.facetName, async () => {
      this.#starts++;
      const code = await this.code();
      const worker = this.env.LOADER.get(`${this.facetName}:${id}`, () => ({
        ...code,
        env: this.facetEnv(),
      }));
      return { class: worker.getDurableObjectClass(this.className) };
    });
  }

  call(method, args = []) {
    return this.facet().then((f) => f.call(method, args));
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
  async alarm() {
    return (await this.facet()).alarm();
  }
  /** For the experiment: what the facet runs and how often it started. */
  async supervision() {
    return {
      code: await this.codeId(),
      starts: this.#starts,
      alarm: await this.ctx.storage.getAlarm(),
    };
  }

  facetEnv() {
    const e = this.ctx.exports;
    const binding = this.binding;
    // the Worker's variables (text) pass as they are; its bindings as RPC stubs
    const vars = Object.fromEntries(
      Object.entries(this.env).filter(([, v]) => typeof v === "string"),
    );
    return {
      ...vars,
      ALARMS: e.Alarms({ props: { binding, name: this.ctx.id.name } }),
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
  codeId() {
    return store(this.env).version();
  }
  async code() {
    return runtimeCode(await store(this.env).list());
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
    const a = await store(this.env).get(this.fragmentId);
    return a ? a.manifest.runtime.hash : "static";
  }
  async code() {
    const id = this.fragmentId;
    const archive = await store(this.env).get(id);
    const known = STATIC.find((s) => s.endsWith(`/${id}`));
    if (!archive && !known) throw new Error(`No fragment "${id}" in this host`);
    return fragmentCode(archive, known);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // the experiment's admin routes (no auth: development only)
    if (url.pathname === "/admin/fragments" && request.method === "PUT") {
      const { manifest, code } = await request.json();
      return Response.json(await store(env).put(manifest, code));
    }
    if (url.pathname === "/admin/fragments" && request.method === "DELETE")
      return Response.json(await store(env).remove(url.searchParams.get("id")));
    if (url.pathname === "/admin/supervision") {
      const [kind, ...name] = url.searchParams.get("name").split(":");
      const ns = kind === "runtime" ? env.RUNTIME : env.FRAGMENT;
      return Response.json(await ns.getByName(name.join(":")).supervision());
    }
    return edge(request, cellEnv(env));
  },
};
