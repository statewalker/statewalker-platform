// The Worker as CellB runs it in a browser's Dedicated Worker (web/cellb-host.ts): the Worker plus
// the browser host's FilesApi backends, and esbuild's WASM from beside it.
import "@statewalker/core.host.browser/backends";
import { esbuildFrom, useEsbuild } from "@statewalker/fragment.build-bundle/esbuild";

useEsbuild(esbuildFrom({ wasmURL: new URL("./esbuild.wasm", self.location.href) }));

export * from "./entry-worker.ts";
export { default } from "./entry-worker.ts";
