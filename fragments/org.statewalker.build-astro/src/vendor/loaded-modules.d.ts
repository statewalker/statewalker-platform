// The modules of the loaded Worker that ./astro-builder/loaded-builder.ts imports: its WebAssembly
// (`esbuild.wasm`, `astro.wasm`), compiled by the Worker Loader that loads it.
declare module "*.wasm" {
  const module: WebAssembly.Module;
  export default module;
}
