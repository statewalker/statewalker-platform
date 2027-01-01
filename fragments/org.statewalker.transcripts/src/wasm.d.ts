// ONNX Runtime, compiled: the host gives it to the Worker as a module.
declare module "*.wasm" {
  const module: WebAssembly.Module;
  export default module;
}
