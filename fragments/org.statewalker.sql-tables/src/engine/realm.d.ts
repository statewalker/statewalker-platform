export type ExtensionName = "parquet" | "excel" | "json";
/** What a host gives (parts.ts), the footers decoded. */
interface Given {
  trampolines: WebAssembly.Module;
  extensions: Record<ExtensionName, WebAssembly.Module>;
  footers: Record<ExtensionName, Uint8Array<ArrayBuffer>>;
}
export declare function use(parts: Given): void;
/** `call` as a WebAssembly function of `signature`. */
export declare function trampoline(call: () => unknown, signature: string): unknown;
/** The module of the library DuckDB opens at `path`: an extension. */
export declare const library: (path: string) => WebAssembly.Module | undefined;
/** What its code would make of a text. */
export declare function refuse(): never;
/** The globals its code sees. */
export declare const surroundings: {
  globalThis: Record<string, unknown>;
  XMLHttpRequest: unknown;
  fetch: () => Promise<never>;
  self: unknown;
  process: undefined;
  document: undefined;
};
//# sourceMappingURL=realm.d.ts.map
