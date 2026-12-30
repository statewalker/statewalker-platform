// The Worker on workerd, Cloudflare and CellB, with esbuild's WASM, a module of it, for the builder.
import { esbuildFrom, useEsbuild } from "@statewalker/fragment.build-bundle/esbuild";
// @ts-expect-error: a WASM module of the Worker
import wasmModule from "esbuild-wasm/esbuild.wasm";

useEsbuild(esbuildFrom({ wasmModule: wasmModule as WebAssembly.Module }));

export * from "./entry-worker.ts";
export { default } from "./entry-worker.ts";
