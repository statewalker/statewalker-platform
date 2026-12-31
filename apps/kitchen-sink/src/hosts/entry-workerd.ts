// The Worker on workerd, Cloudflare and CellB on Node (wrangler.jsonc, scripts/build.ts), with
// esbuild's WASM, a module of the Worker, for its builders, TypeScript's libraries, another, for its
// language service, and DuckDB's modules for SQL on data files.
import { esbuildFrom, useEsbuild } from "@statewalker/fragment.build-bundle/esbuild";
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
import { useTypeScriptLibs } from "@statewalker/fragment.typescript/libs";
// @ts-expect-error: a WASM module of the Worker
import wasmModule from "esbuild-wasm/esbuild.wasm";
// biome-ignore lint/suspicious/noTsIgnore: the build writes the file, not there before
// @ts-ignore
import libs from "../../workerd/typescript-libs.json";

useEsbuild(esbuildFrom({ wasmModule: wasmModule as WebAssembly.Module }));
useDuckDb(async () => ({ duckdb, trampolines, extensions: { excel, json, parquet } }));
useTypeScriptLibs(async (name) => (libs as Record<string, string>)[name]);

export * from "./entry-worker.ts";
export { default } from "./entry-worker.ts";
