// A WASM module, as workerd imports it.
declare module "*.wasm?module" {
  const module: WebAssembly.Module;
  export default module;
}
