// PROBE: what a Worker Loader dynamic worker can be, run as a Durable Object facet of a
// supervisor Durable Object. Each route answers one question of the experiment as JSON.
import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";

/** A stub the supervisor hands the dynamic code: an RPC entrypoint of its own Worker. */
export class Helper extends WorkerEntrypoint {
  hello(who) {
    return `helper says hi to ${who} (props ${JSON.stringify(this.ctx.props)})`;
  }
}

/** The supervisor's Worker Loader, as an RPC stub a facet may hold (the binding itself cannot be
 * passed): it loads code and hands back the dynamic worker's entrypoint. */
export class LoaderProxy extends WorkerEntrypoint {
  load(id, code) {
    return this.env.LOADER.get(id, () => code).getEntrypoint(); // refused: not transferable
  }
  /** What works: the supervisor keeps the dynamic worker and forwards each request to it. */
  fetchIn(id, code, request) {
    return this.env.LOADER.get(id, () => code)
      .getEntrypoint()
      .fetch(request);
  }
}

/** A Durable Object namespace, as an RPC stub: the stub of the object named `name`. */
export class NamespaceProxy extends WorkerEntrypoint {
  getByName(name) {
    const ns = this.env[this.ctx.props.binding];
    return ns.get(ns.idFromName(name));
  }
}

export class Other extends DurableObject {
  ping() {
    return "other DO pong";
  }
}

const code = (version) => ({
  compatibilityDate: "2026-11-01",
  compatibilityFlags: ["nodejs_compat"],
  mainModule: "main.js",
  modules: {
    // two "fragments" in one isolate: they share the module instance of "shared.js"
    "shared.js": "export const registry = new Map();",
    "frag-a.js": `import { registry } from "./shared.js"; registry.set("a", (x) => "a(" + x + ")");`,
    "frag-b.js": `import { registry } from "./shared.js"; registry.set("b", (x) => "b->" + registry.get("a")(x));`,
    "main.js": `
      import { DurableObject } from "cloudflare:workers";
      import { registry } from "./shared.js";
      import "./frag-a.js";
      import "./frag-b.js";
      export class App extends DurableObject {
        async info() {
          const sql = this.ctx.storage.sql;
          sql.exec("CREATE TABLE IF NOT EXISTS t (k TEXT PRIMARY KEY, v INTEGER)");
          sql.exec("INSERT INTO t VALUES ('n', 1) ON CONFLICT(k) DO UPDATE SET v = v + 1");
          const n = sql.exec("SELECT v FROM t WHERE k = 'n'").one().v;
          const kv = (await this.ctx.storage.get("kv")) ?? 0;
          await this.ctx.storage.put("kv", kv + 1);
          return {
            version: ${version},
            sqlCounter: n,
            kvCounter: kv + 1,
            id: String(this.ctx.id),
            idName: this.ctx.id.name ?? null,
            inProcess: registry.get("b")("x"),
            hasFacets: typeof this.ctx.facets?.get === "function",
            hasExports: !!this.ctx.exports,
            envKeys: Object.keys(this.env),
          };
        }
        async alarmProbe() {
          try { await this.ctx.storage.setAlarm(Date.now() + 200); return "setAlarm ok"; }
          catch (e) { return "setAlarm failed: " + e.message; }
        }
        alarm() { globalThis.__alarm = (globalThis.__alarm ?? 0) + 1; }
        alarms() { return globalThis.__alarm ?? 0; }
        async useEnv() {
          const out = {};
          for (const [k, v] of Object.entries(this.env)) {
            try {
              if (k === "HELPER") out[k] = await v.hello("facet");
              else if (k === "OTHER") out[k] = await v.get(v.idFromName("x")).ping();
              else if (k === "LOADER") {
                const w = v.get("nested", () => ({ compatibilityDate: "2026-11-01", mainModule: "m.js",
                  modules: { "m.js": "export default { fetch() { return new Response('nested dynamic worker ok') } }" } }));
                out[k] = await (await w.getEntrypoint().fetch("http://x/")).text();
              } else if (k === "LOADER_PROXY") {
                try {
                const ep = await v.load("nested-2", { compatibilityDate: "2026-11-01", mainModule: "m.js",
                  modules: { "m.js": "export default { fetch() { return new Response('dynamic worker through the proxy ok') } }" } });
                out[k] = await (await ep.fetch("http://x/")).text();
              } catch (e) {
                const res = await v.fetchIn("nested-3", { compatibilityDate: "2026-11-01", mainModule: "m.js",
                  modules: { "m.js": "export default { fetch() { return new Response('dynamic worker through the forwarding proxy ok') } }" } },
                  new Request("http://x/"));
                out[k] = "getEntrypoint refused (" + e.message.slice(0, 60) + "…); forwarded: " + (await res.text());
              }
              } else if (k === "OTHER_PROXY") {
                out[k] = await (await v.getByName("x")).ping();
              } else out[k] = typeof v;
            } catch (e) { out[k] = "error: " + e.message; }
          }
          return out;
        }
        async nestedFacet() {
          if (!this.ctx.facets) return "no ctx.facets in a facet";
          try {
            const stub = this.ctx.facets.get("child", () => ({ class: this.ctx.exports?.Child ?? Child }));
            return await stub.hi();
          } catch (e) { return "nested facet failed: " + e.message; }
        }
      }
      export class Child extends DurableObject { hi() { return "child facet ok"; } }
    `,
  },
  globalOutbound: null,
});

export class Supervisor extends DurableObject {
  facet(version, env, name = "app") {
    return this.ctx.facets.get(name, async () => {
      const worker = this.env.LOADER.get(`app-v${version}-${Object.keys(env).join(",")}`, () => ({
        ...code(version),
        env,
      }));
      return { class: worker.getDurableObjectClass("App") };
    });
  }
  async run(op, version, envKind) {
    const env = {};
    if (envKind.includes("helper"))
      env.HELPER = this.ctx.exports.Helper({ props: { tenant: "t1" } });
    if (envKind.includes("other")) env.OTHER = this.env.OTHER;
    if (envKind.includes("loader")) env.LOADER = this.env.LOADER;
    if (envKind.includes("text")) env.NAME = "a text";
    if (envKind.includes("proxies")) {
      env.LOADER_PROXY = this.ctx.exports.LoaderProxy({});
      env.OTHER_PROXY = this.ctx.exports.NamespaceProxy({ props: { binding: "OTHER" } });
    }
    try {
      if (op === "abort") {
        this.ctx.facets.abort("app", new Error("new code"));
        return { aborted: true };
      }
      if (op === "delete") {
        this.ctx.facets.delete("app");
        return { deleted: true };
      }
      // a facet of its own per set of bindings tried: a running facet keeps the env it started with
      const stub = this.facet(version, env, envKind ? `probe-${envKind}` : "app");
      return await stub[op]();
    } catch (e) {
      return {
        error: String(e?.message ?? e),
        stack: String(e?.stack ?? "")
          .split("\n")
          .slice(0, 3),
      };
    }
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const op = url.searchParams.get("op") ?? "info";
    const version = Number(url.searchParams.get("v") ?? 1);
    const envKind = url.searchParams.get("env") ?? "";
    const sup = env.SUPERVISOR.get(
      env.SUPERVISOR.idFromName(url.searchParams.get("name") ?? "alice/demo"),
    );
    return Response.json(await sup.run(op, version, envKind));
  },
};
