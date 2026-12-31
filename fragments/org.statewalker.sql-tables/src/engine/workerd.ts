// DuckDB for a Worker, on workerd and on CellB: the modules of the package's src/generated/, which the
// application's build puts beside its Worker.

// @ts-expect-error: WASM modules of the Worker
import duckdb from "../generated/duckdb.wasm";
// @ts-expect-error: as above
import excel from "../generated/excel.wasm";
// @ts-expect-error: as above
import json from "../generated/json.wasm";
// @ts-expect-error: as above
import parquet from "../generated/parquet.wasm";
// @ts-expect-error: as above
import trampolines from "../generated/trampolines.wasm";
import type { DuckDbParts } from "./parts.js";

export const workerdDuckDb = async (): Promise<DuckDbParts> => ({
  duckdb,
  trampolines,
  extensions: { parquet, excel, json },
});
