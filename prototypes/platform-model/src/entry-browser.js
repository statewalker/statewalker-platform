// PROTOTYPE: the Worker as CellB runs it in a browser's Dedicated Worker (web/cellb-host.js): the
// platform Worker plus the browser host's FilesApi backends (OPFS, picked local folders).
import "./hosts/browser.js";

export * from "./worker.js";
export { default } from "./worker.js";
