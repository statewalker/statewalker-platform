// The Worker as CellB on Node runs it (wrangler.jsonc `main`): the platform Worker plus the Node
// host's FilesApi backends.
import "@statewalker/core.host.node/backends";

export * from "./entry-workerd.ts";
export { default } from "./entry-workerd.ts";
