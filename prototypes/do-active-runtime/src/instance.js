// A fragment instance: the DO (or facet, or dynamic Worker class) that runs a fragment's server half
// for one configuration, over its own SQLite.
import { DurableObject, RpcTarget } from "cloudflare:workers";

let constructed = 0;
export const nextInstanceNo = () => ++constructed; // per isolate: a new instance after eviction shows a new number

export function wakeCounter(sql) {
  sql.exec("CREATE TABLE IF NOT EXISTS _wakes (id INTEGER PRIMARY KEY, n INTEGER)");
  sql.exec("INSERT INTO _wakes (id, n) VALUES (1, 1) ON CONFLICT(id) DO UPDATE SET n = n + 1");
  return sql.exec("SELECT n FROM _wakes WHERE id = 1").one().n;
}

class Session extends RpcTarget {
  constructor(owner) {
    super();
    this.owner = owner;
  }
  whoami() {
    return this.owner.whoami();
  }
}

export function fragmentInstanceClass(fragment) {
  return class extends DurableObject {
    constructor(ctx, env) {
      super(ctx, env);
      this.instanceNo = nextInstanceNo();
      this.wakes = wakeCounter(ctx.storage.sql);
      this.server = new fragment.Server(ctx.storage.sql);
    }
    activate(configId) {
      this.ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS _config (id TEXT)");
      if (!this.ctx.storage.sql.exec("SELECT id FROM _config").toArray().length)
        this.ctx.storage.sql.exec("INSERT INTO _config (id) VALUES (?)", configId);
      return { manifest: fragment.manifest, ...this.whoami() };
    }
    invoke(method, args) {
      if (typeof this.server[method] !== "function") throw new Error(`no method ${method}`);
      return this.server[method](...args);
    }
    whoami() {
      return { fragment: fragment.manifest.id, name: this.ctx.id?.name ?? null, instanceNo: this.instanceNo, wakes: this.wakes };
    }
    // RPC probes
    abortMe() {
      this.ctx.abort(new Error("probe: abort"));
    }
    openSession() {
      return new Session(this);
    }
    remember(cb) {
      // a stub passed as an argument is disposed when the call returns, unless dup()'d
      this.cb = typeof cb?.dup === "function" ? cb.dup() : cb;
      return true;
    }
    async callRemembered() {
      if (!this.cb) return { error: "nothing remembered (this instance was rebuilt)" };
      return await this.cb();
    }
    async fetch(req) {
      const p = new URL(req.url).pathname;
      if (p.endsWith("/abort")) this.ctx.abort(new Error("probe: abort"));
      if (p.endsWith("/call-remembered")) return Response.json(await this.callRemembered().catch((e) => ({ error: String(e) })));
      return Response.json(this.whoami());
    }
  };
}

