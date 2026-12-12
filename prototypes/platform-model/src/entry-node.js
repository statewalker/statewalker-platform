// PROTOTYPE: the Worker as CellB on Node runs it (wrangler.jsonc `main`): the platform Worker plus
// the Node host's FilesApi backends.
import "./hosts/node.js";

export * from "./worker.js";
export { default } from "./worker.js";
