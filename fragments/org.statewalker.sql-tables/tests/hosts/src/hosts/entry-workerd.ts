// The Worker on workerd and CellB, with DuckDB's WebAssembly, modules of the Worker.
import { useDuckDb } from "@statewalker/fragment.sql-tables/engine";
import { workerdDuckDb } from "@statewalker/fragment.sql-tables/workerd";

useDuckDb(workerdDuckDb);

export * from "./entry-worker.ts";
export { default } from "./entry-worker.ts";
