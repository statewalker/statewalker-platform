// The Worker as CellB runs it in a browser's Dedicated Worker (web/cellb-host.ts): the platform
// Worker plus the browser host's FilesApi backends (OPFS, picked local folders).
import "@statewalker/core.host.browser/backends";

export * from "./entry-workerd.ts";
export { default } from "./entry-workerd.ts";
