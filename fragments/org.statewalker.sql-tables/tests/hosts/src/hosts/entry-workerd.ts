// The Worker on workerd and CellB, with DuckDB's WebAssembly, modules of the Worker.
import { useDuckDb } from "@statewalker/fragment.sql-tables/engine";
// @ts-expect-error: WASM modules of the Worker
import duckdb from "@statewalker/fragment.sql-tables/engine/duckdb.wasm";
// @ts-expect-error: as above
import excel from "@statewalker/fragment.sql-tables/engine/excel.wasm";
// @ts-expect-error: as above
import json from "@statewalker/fragment.sql-tables/engine/json.wasm";
// @ts-expect-error: as above
import parquet from "@statewalker/fragment.sql-tables/engine/parquet.wasm";
// @ts-expect-error: as above
import trampolines from "@statewalker/fragment.sql-tables/engine/trampolines.wasm";

useDuckDb(async () => ({ duckdb, trampolines, extensions: { excel, json, parquet } }));

export * from "./entry-worker.ts";
export { default } from "./entry-worker.ts";
