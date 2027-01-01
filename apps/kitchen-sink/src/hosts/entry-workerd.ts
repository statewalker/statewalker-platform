// The Worker on workerd, Cloudflare and CellB on Node (wrangler.jsonc, scripts/build.ts), with
// esbuild's WASM, a module of the Worker, for its builders, TypeScript's libraries, another, for its
// language service, and DuckDB's modules for SQL on data files.
import { esbuildFrom, useEsbuild } from "@statewalker/fragment.build-bundle/esbuild";
import { useDuckDb } from "@statewalker/fragment.sql-tables/engine";
import { workerdDuckDb } from "@statewalker/fragment.sql-tables/workerd";
import { useTypeScriptLibs } from "@statewalker/fragment.typescript/libs";
// @ts-expect-error: a WASM module of the Worker
import wasmModule from "esbuild-wasm/esbuild.wasm";
// biome-ignore lint/suspicious/noTsIgnore: the build writes the file, not there before
// @ts-ignore
import libs from "../../workerd/typescript-libs.json";

useEsbuild(esbuildFrom({ wasmModule: wasmModule as WebAssembly.Module }));
useDuckDb(workerdDuckDb);
useTypeScriptLibs(async (name) => (libs as Record<string, string>)[name]);

export * from "./entry-worker.ts";
export { default } from "./entry-worker.ts";
