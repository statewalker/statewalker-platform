// The Worker as CellB runs it in a browser's Dedicated Worker (web/cellb-host.ts): the Worker plus
// the browser host's FilesApi backends, and DuckDB's WebAssembly from beside it.
import "@statewalker/core.host.browser/backends";
import { fetchDuckDb, useDuckDb } from "@statewalker/fragment.sql-tables/engine";

useDuckDb(fetchDuckDb((file) => new URL(`./duckdb/${file}`, self.location.href)));

export * from "./entry-worker.ts";
export { default } from "./entry-worker.ts";
