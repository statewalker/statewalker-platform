// The Worker on workerd and Cloudflare, with esbuild's WASM as a module of its own.
import { esbuildFrom, useEsbuild } from "@statewalker/fragment.build-bundle/esbuild";
import wasmModule from "esbuild-wasm/esbuild.wasm";

useEsbuild(esbuildFrom({ wasmModule: wasmModule as WebAssembly.Module }));

export * from "./entry-worker.ts";
export { default } from "./entry-worker.ts";
