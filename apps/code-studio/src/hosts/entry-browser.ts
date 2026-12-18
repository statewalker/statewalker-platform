// The Worker as CellB runs it in a browser's Dedicated Worker (web/cellb-host.ts): the Worker plus
// the browser host's FilesApi backends (OPFS, picked local folders), with what its builds and its
// language service need, fetched from beside it in the build (scripts/build.ts copies them):
// esbuild's WASM for server bundles, TypeScript's libraries for the TypeScript fragment.
import "@statewalker/core.host.browser/backends";
import { esbuildFrom, useEsbuild } from "@statewalker/fragment.build-bundle/esbuild";
import { fetchLibs, useTypeScriptLibs } from "@statewalker/fragment.typescript/libs";

useEsbuild(esbuildFrom({ wasmURL: new URL("./esbuild.wasm", self.location.href) }));
useTypeScriptLibs(fetchLibs(new URL("./typescript/", self.location.href)));

export * from "./entry-workerd.ts";
export { default } from "./entry-workerd.ts";
