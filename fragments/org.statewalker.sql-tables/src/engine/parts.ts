// Where a host's DuckDB comes from: its WebAssembly compiled, by the host, before the runtime starts.
// workerd compiles none at run time, so its Worker imports the modules; a page and CellB in a tab
// fetch them. An application's entry says which, once, with `useDuckDb`; without it the server part
// has no engine and says so. The files are the package's `engine/`.

import type { ExtensionName } from "./realm.js";

export interface DuckDbParts {
  duckdb: WebAssembly.Module;
  trampolines: WebAssembly.Module;
  extensions: Record<ExtensionName, WebAssembly.Module>;
}

let load: (() => Promise<DuckDbParts>) | undefined;
let loaded: Promise<DuckDbParts> | undefined;

/** Sets how this host gets DuckDB; called at the first query, once. */
export function useDuckDb(parts: () => Promise<DuckDbParts>): void {
  load = parts;
  loaded = undefined;
}

/** Whether this host has DuckDB. */
export const hasDuckDb = () => !!load;

/** This host's DuckDB; asked for again after a failure. */
export function duckDbParts(): Promise<DuckDbParts> {
  if (!load) return Promise.reject(new Error("This host has no DuckDB: its entry calls useDuckDb"));
  loaded ??= load();
  const at = loaded;
  at.catch(() => {
    if (loaded === at) loaded = undefined;
  });
  return at;
}

/** A module that a site keeps packed (scripts/site.ts). */
const unpacked = ({ body }: Response) =>
  new Response(body?.pipeThrough(new DecompressionStream("gzip")), {
    headers: { "content-type": "application/wasm" },
  });

/** The parts, each fetched from its address. */
export const fetchDuckDb =
  (urlOf: (file: string) => string | URL) => async (): Promise<DuckDbParts> => {
    const get = async (name: string) => {
      const url = String(urlOf(`${name}.wasm`));
      const sent = await fetch(url);
      if (!sent.ok) throw new Error(`${url}: ${sent.status}`);
      const response = /\.gzip$/.test(url) ? unpacked(sent) : sent;
      // compiled while it comes, where the server says what it is
      return /^application\/wasm/.test(response.headers.get("content-type") ?? "")
        ? WebAssembly.compileStreaming(response)
        : WebAssembly.compile(await response.arrayBuffer());
    };
    const [duckdb, trampolines, parquet, excel, json] = await Promise.all([
      get("duckdb"),
      get("trampolines"),
      get("parquet"),
      get("excel"),
      get("json"),
    ]);
    return { duckdb, trampolines, extensions: { parquet, excel, json } };
  };
