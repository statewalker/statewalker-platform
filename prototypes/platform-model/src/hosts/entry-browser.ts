// PROTOTYPE: the Worker as CellB runs it in a browser's Dedicated Worker (web/cellb-host.ts): the
// platform Worker plus the browser host's FilesApi backends (OPFS, picked local folders).
import "./browser-backends.ts";

export * from "./worker.ts";
export { default } from "./worker.ts";
