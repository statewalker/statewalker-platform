// The Worker on workerd and Cloudflare (wrangler.jsonc, scripts/build.ts), with esbuild's WASM, a
// module of the Worker, for its builders. Its language service needs TypeScript's libraries from
// its host: not set up here yet, so on workerd the TypeScript commands say so (the README's hosts).
import { esbuildFrom, useEsbuild } from "@statewalker/fragment.build-bundle/esbuild";
// @ts-expect-error: a WASM module of the Worker
import wasmModule from "esbuild-wasm/esbuild.wasm";

useEsbuild(esbuildFrom({ wasmModule: wasmModule as WebAssembly.Module }));

export * from "./entry-worker.ts";
export { default } from "./entry-worker.ts";
