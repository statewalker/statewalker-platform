// What stands around DuckDB's code (scripts/engine.ts puts this module into engine/duckdb.js): the
// WebAssembly it may not make itself, its extensions, and in the place of the network nothing.
//
// One per JavaScript realm, as duckdb-wasm's own state of a host is; each database has its memory.

export type ExtensionName = "parquet" | "excel" | "json";

/** What a host gives (parts.ts), the footers decoded. */
interface Given {
  trampolines: WebAssembly.Module;
  extensions: Record<ExtensionName, WebAssembly.Module>;
  footers: Record<ExtensionName, Uint8Array<ArrayBuffer>>;
}

let given: Given | undefined;
let signatures: string[] = [];

export function use(parts: Given): void {
  given = parts;
  signatures = WebAssembly.Module.exports(parts.trampolines).map((e) => e.name);
}

const extensionAt = (path: string) => {
  const name = /(?:^|\/)(\w+)\.duckdb_extension\.wasm$/.exec(path)?.[1] as ExtensionName;
  return given?.extensions[name] && name;
};

/** `call` as a WebAssembly function of `signature`. */
export function trampoline(call: () => unknown, signature: string): unknown {
  if (!given || !signatures.includes(signature))
    throw new Error(`The engine has no function of the signature ${signature}`);
  const e = Object.fromEntries(signatures.map((s) => [s, call]));
  return new WebAssembly.Instance(given.trampolines, { e }).exports[signature];
}

/** The module of the library DuckDB opens at `path`: an extension. */
export const library = (path: string): WebAssembly.Module | undefined => {
  const name = extensionAt(path);
  return name && given?.extensions[name];
};

/** What its code would make of a text. */
export function refuse(): never {
  throw new Error("The engine runs no code from a text");
}

/** Its requests: an extension's file, of which DuckDB reads the end; anything else fails. */
class Request {
  status = 0;
  response: ArrayBuffer | undefined;
  responseText = "";
  responseType = "";
  #url = "";
  open(_method: string, url: string) {
    this.#url = url;
  }
  overrideMimeType() {}
  setRequestHeader() {}
  getAllResponseHeaders() {
    return "";
  }
  getResponseHeader() {
    return null;
  }
  send() {
    const name = extensionAt(this.#url);
    if (!name || !given) return;
    this.status = 200;
    this.response = given.footers[name].slice().buffer;
  }
}

const self = { location: { href: "http://engine.invalid/" } };

/** The globals its code sees. */
export const surroundings: {
  globalThis: Record<string, unknown>;
  XMLHttpRequest: unknown;
  fetch: () => Promise<never>;
  self: unknown;
  process: undefined;
  document: undefined;
} = {
  globalThis: {
    WorkerGlobalScope: Object,
    XMLHttpRequest: Request,
    FinalizationRegistry: globalThis.FinalizationRegistry,
    self,
  },
  XMLHttpRequest: Request,
  fetch: () => Promise.reject(new Error("The engine has no network")),
  self,
  process: undefined,
  document: undefined,
};
