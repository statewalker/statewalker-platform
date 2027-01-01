// The Worker as CellB on Node and on Bun runs it (wrangler.jsonc `main`): workerd's, with the Node
// host's FilesApi backends.
import "@statewalker/core.host.node/backends";

export * from "./entry-workerd.ts";
export { default } from "./entry-workerd.ts";
