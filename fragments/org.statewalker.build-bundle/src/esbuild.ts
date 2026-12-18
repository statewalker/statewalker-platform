// Where the server bundle builder's esbuild comes from on each host (statewalker/statewalker-root
// #859): on Node, esbuild-wasm runs as it is; in a browser or a Worker (workerd, Cloudflare,
// CellB), its WASM must be handed over first, as a compiled module (a Worker imports it) or a
// URL (a page serves it). A host's entry calls `useEsbuild` once, before the runtime starts.

import type * as Esbuild from "esbuild-wasm";

export type EsbuildApi = Pick<typeof Esbuild, "build" | "transform">;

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

/** This host's esbuild, loaded once; an Error when the host set none up and is not Node. */
export function esbuild(): Promise<EsbuildApi> {
  loaded ??= (async () => {
    if (loader) return loader();
    if (!onNode())
      throw new Error("esbuild is not set up on this host: its entry calls useEsbuild()");
    return (await import("esbuild-wasm")) as EsbuildApi;
  })();
  const at = loaded;
  at.catch(() => {
    if (loaded === at) loaded = undefined;
  });
  return at;
}
