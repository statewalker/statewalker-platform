// PROTOTYPE (statewalker/statewalker-root#978): the app runtime's link layer. The host owns every
// link (app-runtimes ADR point 5): an adapter holds a proxy, the layer keeps a registry of the
// live proxies per instance through WeakRef (the registry never keeps an adapter alive) and a
// FinalizationRegistry that only cleans the registry (finalization timing is not guaranteed, so it
// never signals liveness). Signals from the nodes (`moved`, `down`) and from the layer's own
// stream to each node (its close is the cross-process stand-in for a Web Lock released by a dead
// holder) invalidate the links of the instances concerned and tell their adapters at once. The
// next call re-resolves the owner (through any live node: the cluster routes it to its target)
// and retries ONCE if the call is safe to retry: a read, or a write carrying a call id that the
// instance stores with its effect (exactly once).

export class Links {
  /** @param nodes Map node id → base URL of the nodes the runtime may enter through */
  constructor(nodes, { timeoutMs = 3000, signalWaitMs = 2500 } = {}) {
    this.nodes = nodes;
    this.down = new Set();
    this.timeoutMs = timeoutMs;
    this.signalWaitMs = signalWaitMs;
    /** instance name → Set<WeakRef<LinkState>> */
    this.registry = new Map();
    this.finalizer = new FinalizationRegistry(({ name, ref }) => {
      const set = this.registry.get(name);
      set?.delete(ref);
      if (set?.size === 0) this.registry.delete(name);
      this.stats.finalized++;
    });
    this.stats = { calls: 0, retried: 0, failed: 0, notified: 0, finalized: 0, signals: [] };
    this.waiters = new Set();
    this.streams = new Map();
    this.rr = 0;
  }

  /** Follows every node's event stream; a stream that ends is that node down. */
  watch() {
    for (const [node, url] of this.nodes) if (!this.streams.has(node)) this.#follow(node, url);
  }
  #follow(node, url) {
    const ctrl = new AbortController();
    this.streams.set(node, ctrl);
    (async () => {
      try {
        const res = await fetch(`${url}/events?from=runtime`, { signal: ctrl.signal });
        const reader = res.body.getReader();
        let buf = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += new TextDecoder().decode(value);
          let i;
          while ((i = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, i).trim();
            buf = buf.slice(i + 1);
            if (line) this.#signal(JSON.parse(line), Date.now());
          }
        }
      } catch {}
      if (ctrl.signal.aborted) return;
      this.streams.delete(node);
      this.#signal({ type: "down", node, reason: "runtime's stream to it ended", from: "runtime" }, Date.now());
    })();
  }
  close() {
    for (const c of this.streams.values()) c.abort();
  }

  #signal(e, at) {
    if (e.type === "down") {
      if (e.node && !this.down.has(e.node)) {
        this.down.add(e.node);
        this.stats.signals.push({ type: "down", node: e.node, from: e.from, reason: e.reason, at });
      }
      this.invalidate((s) => s.owner === e.node, `owner ${e.node} down (${e.reason})`);
    } else if (e.type === "moved" && e.name) {
      this.invalidate((s) => s.name === e.name, `moved${e.to ? ` to ${e.to}` : ""}`);
    } else if (e.type === "left" || e.type === "draining") {
      if (e.type === "left") this.down.add(e.node);
    }
    for (const w of this.waiters) w(e);
  }

  /** Marks the links matching `pred` stale and tells their adapters. */
  invalidate(pred, reason) {
    for (const [name, set] of this.registry)
      for (const ref of set) {
        const s = ref.deref();
        if (!s) {
          set.delete(ref);
          continue;
        }
        if (!pred(s) || !s.owner) continue;
        s.owner = undefined;
        this.stats.notified++;
        s.onInvalidate?.(reason, name);
      }
  }

  /** A proxy for instance `name`: `link.read()`, `link.append(v, { callId })`, … */
  link(name, { onInvalidate } = {}) {
    const state = { name, owner: undefined, onInvalidate };
    const proxy = new Proxy(
      {},
      {
        get: (_t, method) =>
          method === "then" ? undefined : (...args) => this.#call(state, String(method), args),
      },
    );
    const ref = new WeakRef(state);
    let set = this.registry.get(name);
    if (!set) this.registry.set(name, (set = new Set()));
    set.add(ref);
    // the proxy keeps its state alive; once the adapter drops the proxy both go
    this.finalizer.register(proxy, { name, ref });
    return proxy;
  }

  #entry() {
    const live = [...this.nodes.keys()].filter((n) => !this.down.has(n));
    const pool = live.length ? live : [...this.nodes.keys()];
    return pool[this.rr++ % pool.length];
  }

  async #send(node, body) {
    const res = await fetch(`${this.nodes.get(node)}/call`, {
      method: "POST",
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const r = await res.json();
    if (r.error) throw Object.assign(new Error(r.error), { retry: r.retry });
    return r;
  }

  /** Waits for a signal about `node` (down) or `name` (moved), at most signalWaitMs. */
  #signalFor(node, name) {
    if (this.down.has(node)) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(t);
        this.waiters.delete(w);
        resolve();
      };
      const w = (e) => {
        if ((e.type === "down" && e.node === node) || (e.type === "moved" && e.name === name)) done();
      };
      const t = setTimeout(done, this.signalWaitMs);
      this.waiters.add(w);
    });
  }

  async #call(state, method, args) {
    const last = args.at(-1);
    const opts = last && typeof last === "object" && ("callId" in last || "safe" in last) ? args.pop() : {};
    const safe = method === "read" || opts.safe || !!opts.callId;
    const body = { name: state.name, method, args, callId: opts.callId };
    this.stats.calls++;
    const first = state.owner && !this.down.has(state.owner) ? state.owner : this.#entry();
    try {
      const r = await this.#send(first, body);
      state.owner = r.node;
      return r.value;
    } catch (e) {
      const wasOwner = state.owner;
      state.owner = undefined;
      if (!safe) {
        this.stats.failed++;
        throw e;
      }
      // no signal yet (a call raced the detection): wait for one, briefly, then re-resolve
      if (wasOwner) await this.#signalFor(wasOwner, state.name);
      else await new Promise((r) => setTimeout(r, 200));
      this.stats.retried++;
      try {
        const r = await this.#send(this.#entry(), body);
        state.owner = r.node;
        return r.value;
      } catch (e2) {
        this.stats.failed++;
        throw e2;
      }
    }
  }
}
