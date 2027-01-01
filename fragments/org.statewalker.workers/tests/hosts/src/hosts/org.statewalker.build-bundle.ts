// What the server bundle's builder needs on Cloudflare, where each fragment is a Worker of its own
// here, built from its source: esbuild's WASM, a module of that Worker.
// @ts-expect-error: a WASM module of the Worker
import wasmModule from "esbuild-wasm/esbuild.wasm";
import {
  esbuildFrom,
  useEsbuild,
} from "../../../../../org.statewalker.build-bundle/src/esbuild.ts";

useEsbuild(esbuildFrom({ wasmModule: wasmModule as WebAssembly.Module }));
