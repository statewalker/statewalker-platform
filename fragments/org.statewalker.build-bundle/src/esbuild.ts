// Where the server bundle builder's esbuild comes from on each host (statewalker/statewalker-root
// #859): on Node, esbuild-wasm runs as it is; in a browser or a Worker (workerd, Cloudflare,
// CellB), its WASM must be handed over first, as a compiled module (a Worker imports it) or a
// URL (a page serves it). A host's entry calls `useEsbuild` once, before the runtime starts.

import type * as Esbuild from "esbuild-wasm";

export type EsbuildApi = Pick<typeof Esbuild, "build" | "transform" | "version">;

let loader: (() => Promise<EsbuildApi>) | undefined;
let loaded: Promise<EsbuildApi> | undefined;

/** Sets how this host gets esbuild: a function answering it initialized. */
export function useEsbuild(load: () => Promise<EsbuildApi>): void {
  loader = load;
  loaded = undefined;
}

/** esbuild-wasm initialized from its compiled WASM module (a Worker's import of
 * `esbuild-wasm/esbuild.wasm`) or its URL, with no Web Worker of its own. */
export function esbuildFrom(wasm: { wasmModule: WebAssembly.Module } | { wasmURL: string | URL }) {
  return async (): Promise<EsbuildApi> => {
    const esbuild = await import("esbuild-wasm");
    await esbuild.initialize({ ...wasm, worker: false });
    return esbuild;
  };
}

const onNode = () =>
  typeof process !== "undefined" &&
  !!(process as { versions?: { node?: string } }).versions?.node &&
  typeof (globalThis as { WebSocketPair?: unknown }).WebSocketPair === "undefined";

/**
 * esbuild on Node, one process for every project of the server: what it calls back (a plugin that
 * reads the project's files) runs in the async context of whoever started that process, another
 * Durable Object perhaps, whose storage it may not read. Each build's callbacks get the context
 * the build was asked in.
 */
function inCallersContext(api: EsbuildApi): EsbuildApi {
  const { AsyncResource } = process.getBuiltinModule("node:async_hooks");
  const bound = (plugin: Esbuild.Plugin): Esbuild.Plugin => ({
    ...plugin,
    setup: (b) =>
      plugin.setup({
        ...b,
        onStart: (callback) => b.onStart(AsyncResource.bind(callback)),
        onEnd: (callback) => b.onEnd(AsyncResource.bind(callback)),
        onResolve: (options, callback) => b.onResolve(options, AsyncResource.bind(callback)),
        onLoad: (options, callback) => b.onLoad(options, AsyncResource.bind(callback)),
        onDispose: (callback) => b.onDispose(AsyncResource.bind(callback)),
      }),
  });
  return {
    // the rest as it is: the Astro builder reads its version, to fetch the WASM of the same
    ...api,
    build: ((options: Esbuild.BuildOptions) =>
      api.build(
        options.plugins ? { ...options, plugins: options.plugins.map(bound) } : options,
      )) as EsbuildApi["build"],
  };
}

/** This host's esbuild, loaded once; an Error when the host set none up and is not Node. */
export function esbuild(): Promise<EsbuildApi> {
  loaded ??= (async () => {
    if (loader) return loader();
    if (!onNode())
      throw new Error("esbuild is not set up on this host: its entry calls useEsbuild()");
    return inCallersContext((await import("esbuild-wasm")) as EsbuildApi);
  })();
  const at = loaded;
  at.catch(() => {
    if (loaded === at) loaded = undefined;
  });
  return at;
}
