// The Worker as CellB on Node and on Bun runs it (wrangler.jsonc `main`): the Worker plus the Node
// host's FilesApi backends; esbuild-wasm runs as it is.
import "@statewalker/core.host.node/backends";

export * from "./entry-worker.ts";
export { default } from "./entry-worker.ts";
