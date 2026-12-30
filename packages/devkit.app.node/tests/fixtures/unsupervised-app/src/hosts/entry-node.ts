// The Worker as CellB on Node runs it (wrangler.jsonc `main`).
import "@statewalker/core.host.node/backends";

export * from "./entry-workerd.js";
export { default } from "./entry-workerd.js";
