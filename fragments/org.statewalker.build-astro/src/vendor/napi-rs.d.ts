// @napi-rs/wasm-runtime ships no types for its runtime entry: what the vendored compiler uses.
declare module "@napi-rs/wasm-runtime" {
  export const getDefaultContext: () => unknown;
  export const instantiateNapiModuleSync: (
    wasm: unknown,
    options: Record<string, unknown>,
  ) => { napiModule: { exports: Record<string, unknown> }; instance: WebAssembly.Instance };
  export class WASI {
    constructor(options: Record<string, unknown>);
    initialize(instance: WebAssembly.Instance): void;
    readonly wasiImport: Record<string, unknown>;
  }
}
