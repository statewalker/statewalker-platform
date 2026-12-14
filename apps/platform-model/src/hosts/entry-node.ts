// PROTOTYPE: the Worker as CellB on Node runs it (wrangler.jsonc `main`): the platform Worker plus
// the Node host's FilesApi backends.
import "./node-backends.ts";

export * from "./worker.ts";
export { default } from "./worker.ts";
