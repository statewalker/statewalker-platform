// What the scripts' server part needs of workerd, Cloudflare and CellB: esbuild's WASM, a module of
// the Worker. The Worker imports it (entry-workerd.ts), and on Cloudflare the fragment's own Worker.
import { esbuildFrom, useEsbuild } from "@statewalker/fragment.build-bundle/esbuild";
// @ts-expect-error: a WASM module of the Worker
import wasmModule from "esbuild-wasm/esbuild.wasm";

useEsbuild(esbuildFrom({ wasmModule: wasmModule as WebAssembly.Module }));
