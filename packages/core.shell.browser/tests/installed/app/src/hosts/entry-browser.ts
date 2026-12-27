// The Worker as CellB runs it in the page's Dedicated Worker (web/cellb-host.ts).
import "@statewalker/core.host.browser/backends";

export * from "./entry-workerd.js";
export { default } from "./entry-workerd.js";
