// The call context a facet runs a call in: the principal the RUNTIME bound to the originating
// request, and the context's id, which nested calls carry back to the runtime. Fragment code reads
// `caller()`; it never passes a caller itself.
//
// It needs AsyncLocalStorage (node:async_hooks). CellB's loaded-code isolates do not offer it: there
// a naive store stands in, which is wrong as soon as two calls interleave in one facet (`nested`).

class NaiveStore {
  #store;
  getStore() {
    return this.#store;
  }
  run(store, f) {
    const before = this.#store;
    const restore = () => {
      this.#store = before;
    };
    this.#store = store;
    try {
      const r = f();
      if (r instanceof Promise) return r.finally(restore);
      restore();
      return r;
    } catch (e) {
      restore();
      throw e;
    }
  }
}

let Als;
try {
  ({ AsyncLocalStorage: Als } = await import("node:async_hooks"));
} catch {
  Als = NaiveStore;
}
export const hasAsyncContext = Als !== NaiveStore;
export const calls = new Als();
export const caller = () => calls.getStore()?.principal;
