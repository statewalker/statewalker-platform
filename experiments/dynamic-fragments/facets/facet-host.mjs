// What every facet runs: the fragments placed in it, and handles (resources, mounts) whose
// `require(token)` answers a local adapter when the provider is here, else a PROXY whose every
// method is an RPC through the supervisor to the runtime, which routes it. The same fragment code
// runs either way ("write once, place anywhere").
//
// Access (ACCESS=1): the runtime is the one place that decides.
//   - `requires`: a fragment's handles answer only the tokens it declared (checked where the call
//     starts, in process or in the runtime for a proxied call: the runtime knows which facet asks,
//     from the supervisor's props, which the facet cannot forge);
//   - the principal: the runtime binds it to the originating request, as a call context with a
//     random id; nested calls carry the id back, the runtime looks the principal up and ignores
//     any caller in the arguments or in a context a facet makes up.
import { DurableObject } from "cloudflare:workers";
import { calls } from "./context.mjs";
import { FRAGMENTS } from "./fragments.mjs";

const mimeOf = (path) => (path.endsWith(".md") ? "text/markdown" : "application/octet-stream");

export class FacetHost extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.placement = JSON.parse(env.PLACEMENT); // fragment -> "runtime" | "own"
    this.role = env.ROLE; // "runtime" or a fragment id
    this.access = env.ACCESS === "1";
    this.local = new Map(); // token id -> provider
    this.owner = new Map(); // token id -> fragment id
    this.requires = {}; // fragment id -> token ids
    for (const [id, f] of Object.entries(FRAGMENTS)) {
      const here = this.placement[id] === "runtime" ? this.role === "runtime" : this.role === id;
      this.requires[id] = new Set(f.requires);
      for (const p of f.make(ctx)) {
        this.owner.set(p.id, id);
        if (here) this.local.set(p.id, p);
      }
    }
    this.handles = new Map();
    this.versions = new Map();
    this.active = new Map(); // (runtime) call context id -> principal
    this.remoteCalls = 0;
  }

  /** `uri` as fragment `as` sees it. */
  handle(uri, as) {
    const key = `${as} ${uri}`;
    let h = this.handles.get(key);
    if (h) return h;
    const host = this;
    const resource = uri.startsWith("resource://");
    const path = resource ? uri.slice("resource://p".length) : "/";
    const memo = new Map();
    h = {
      uri,
      path,
      level: resource ? "resource" : "mount",
      mime: resource ? mimeOf(path) : undefined,
      memo(key, compute) {
        const v = host.versions.get(uri) ?? 0;
        const hit = memo.get(key);
        if (hit && hit.v === v) return hit.value;
        const value = compute();
        memo.set(key, { v, value });
        return value;
      },
      changed() {
        host.bump(uri);
        void host.env.HOST.changed(host.role, uri); // the others' memos too
      },
      get: (token) => host.adapter(token.id, uri, as),
      require(token) {
        const a = host.adapter(token.id, uri, as);
        if (!a) throw new Error(`No adapter "${token.id}" on ${uri}`);
        return a;
      },
      /** For the probe only: run `f` in a context the fragment makes up itself. */
      forge: (context, f) => calls.run(context, f),
    };
    this.handles.set(key, h);
    return h;
  }

  bump(uri) {
    this.versions.set(uri, (this.versions.get(uri) ?? 0) + 1);
  }

  check(as, id) {
    if (this.access && as !== "runtime" && !this.requires[as]?.has(id))
      throw new Error(`"${as}" did not declare "${id}" in its requires`);
  }

  /** The adapter `id` on `uri` for fragment `as`: local, or a proxy over RPC (sync, like today's
   * `require`; every method of the proxy is async). */
  adapter(id, uri, as) {
    this.check(as, id);
    const p = this.local.get(id);
    if (p) return p.create(this.handle(uri, this.owner.get(id)));
    if (!this.owner.has(id)) return undefined;
    return new Proxy(
      {},
      {
        get: (_, method) =>
          method === "then"
            ? undefined
            : (...args) => {
                this.remoteCalls++;
                const context = calls.getStore()?.id;
                // in the runtime: straight to the owner; in a fragment's facet: to the runtime
                return this.role === "runtime"
                  ? this.env.HOST.call(
                      this.owner.get(id),
                      id,
                      uri,
                      String(method),
                      args,
                      this.context(),
                    )
                  : this.env.HOST.route(id, uri, String(method), args, context);
              },
      },
    );
  }

  /** (runtime) the context to hand the owner: the current one, as the runtime bound it. */
  context() {
    const store = calls.getStore();
    return store ? { id: store.id, principal: store.principal } : undefined;
  }

  /** (runtime) a request's entry: binds its principal to a new call context. */
  async enter(principal, id, uri, method, args) {
    const context = { id: crypto.randomUUID(), principal };
    this.active.set(context.id, principal);
    try {
      return await calls.run(context, () => this.adapter(id, uri, "runtime")[method](...args));
    } finally {
      this.active.delete(context.id);
    }
  }

  /** (runtime) a call a fragment's facet makes: `from` is the supervisor's, not the facet's word.
   * The principal is the one bound to `contextId`, whatever the arguments say. */
  async route(from, id, uri, method, args, contextId) {
    if (this.access) {
      this.check(from, id);
      if (!this.active.has(contextId)) throw new Error(`No call in progress as "${contextId}"`);
    }
    const context = { id: contextId, principal: this.active.get(contextId) };
    return calls.run(context, () => this.adapter(id, uri, "runtime")[method](...args));
  }

  /** (a fragment's facet) a call the runtime routed here, in the runtime's context. */
  async call(id, uri, method, args, context) {
    const run = () => {
      const p = this.local.get(id);
      if (!p) throw new Error(`No adapter "${id}" here`);
      return p.create(this.handle(uri, this.owner.get(id)))[method](...args);
    };
    return context ? calls.run(context, run) : run();
  }

  /** A resource changed elsewhere: memos here recompute; the runtime fans it out. */
  async changed(from, uri) {
    this.bump(uri);
    if (this.role !== "runtime") return;
    for (const f of Object.keys(this.placement))
      if (this.placement[f] === "own" && f !== from) await this.env.HOST.changedIn(f, uri);
  }

  stats() {
    return { remoteCalls: this.remoteCalls };
  }

  /** CPU-bound work, for the parallelism check. */
  spin(loops) {
    let n = 0;
    for (let i = 0; i < loops; i++) n = (n * 31 + i) | 0;
    return n;
  }
}
