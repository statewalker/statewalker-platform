// PROTOTYPE: the fragment format and its two halves.
//
// A fragment is ONE plain object (data + functions), no class to inherit, no manifest files:
//
//   export default {
//     id: "org.example.markdown", version: "1.0.0",
//     settings: { theme: "plain" },               // defaults, read as "<id>/<key>"
//     server: { async track(ctx, path) {…} },     // runs in the fragment instance (its own DO, its kv)
//     adapters: [                                  // run in the app runtime, register on the workspace
//       { id: "markdown/html", level: "resource", mime: ["text/markdown"], view: "html",
//         create: (resource, f) => ({ open: async (params) => … }) },
//     ],
//     commands: {                                  // run in the app runtime; JSON in, JSON out
//       "markdown/save": { title: "Save", run: async ({ workspace, f }, { uri, text }) => … },
//     },
//   };
//
// `f` gives an adapter what it needs from its own fragment: `f.call(method, …args)` reaches the
// fragment's instance (cloneable values only), `f.setting(handle, key)` reads a setting through the
// scope chain (runtime.js). A command gets the same `f`, the workspace (to resolve URIs) and the
// runtime's own methods (`runtime.addProject`, `runtime.run`). Cross-fragment work stays in the runtime: an adapter reads another
// fragment's adapter in process (`resource.require("files/content")`), never instance-to-instance.
//
// Replaces (NOTES.md §2): the `AppFragment` class of platform.md; kernel.core's FragmentModule
// `init(ctx)` + `ctx.adapters.register` + contribution snapshots + lazy stand-ins
// (packages/kernel.core/src/app-runtime-object.ts); `serveFragment` + one DO class per fragment
// (packages/kernel.core/src/worker.ts); fragment.jsonc + fragment.<aspect>.jsonc manifests
// (ADR 2026-11-18-fragment-manifest-and-extension-points); do-active-runtime's fragments.js.
// Laziness comes for free: an adapter is a plain object; the instance is reached only on `f.call`.

import { openFiles } from "./files-backends.js";

/** Identity: a hook for editors and types. */
export const defineFragment = (fragment) => fragment;

/**
 * Registers a fragment's adapters on a registry (app-runtime side).
 * @param {import("./adapters.js").Registry} registry
 * @param {(method: string, args: unknown[]) => Promise<unknown>} link the fragment's instance
 * @param {{ workspace: object, runtime: object }} scope what its commands run against
 */
export function contribute(registry, fragment, link, scope) {
  const f = {
    id: fragment.id,
    call: (method, ...args) => link(method, args),
    setting: (handle, key) => handle.require("runtime/settings").get(`${fragment.id}/${key}`),
  };
  for (const a of fragment.adapters ?? [])
    registry.add({ ...a, source: fragment.id, create: (h) => a.create(h, f) });
  for (const [id, c] of Object.entries(fragment.commands ?? {}))
    registry.addCommand({
      id,
      source: fragment.id,
      title: c.title,
      run: (args) => c.run({ ...scope, f }, args ?? {}),
    });
}

/**
 * The fragment instance: one per (app runtime, fragment), hosting the fragment's `server` methods.
 * Its context: `kv` (its own storage), `appRuntime` (who called), `files(spec)` (a FilesApi from the
 * host's backends, files-backends.js; opened once per spec while the instance is awake).
 */
export class FragmentCell {
  #files = new Map();

  constructor(kv, env, catalog) {
    this.kv = kv;
    this.catalog = catalog;
    this.wakes = (kv.get("_wakes") ?? 0) + 1;
    kv.put("_wakes", this.wakes);
  }

  async invoke(appRuntime, fragmentId, method, args) {
    const fn = this.catalog.fragments.get(fragmentId)?.server?.[method];
    if (typeof fn !== "function")
      throw new Error(`"${fragmentId}" has no server method "${method}"`);
    const files = (spec) => {
      const key = JSON.stringify(spec);
      if (!this.#files.has(key)) {
        const opened = openFiles(spec, { kv: this.kv });
        opened.catch(() => this.#files.delete(key)); // a refused grant may be given later
        this.#files.set(key, opened);
      }
      return this.#files.get(key);
    };
    return fn({ kv: this.kv, appRuntime, files }, ...args);
  }

  stats() {
    return { wakes: this.wakes, keys: this.kv.list().map(([k]) => k) };
  }
}
