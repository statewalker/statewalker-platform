import type { ExtensionName } from "./realm.js";
export interface DuckDbParts {
  duckdb: WebAssembly.Module;
  trampolines: WebAssembly.Module;
  extensions: Record<ExtensionName, WebAssembly.Module>;
}
/** Sets how this host gets DuckDB; called at the first query, once. */
export declare function useDuckDb(parts: () => Promise<DuckDbParts>): void;
/** Whether this host has DuckDB. */
export declare const hasDuckDb: () => boolean;
/** This host's DuckDB; asked for again after a failure. */
export declare function duckDbParts(): Promise<DuckDbParts>;
/** The parts, each fetched from its address. */
export declare const fetchDuckDb: (
  urlOf: (file: string) => string | URL,
) => () => Promise<DuckDbParts>;
//# sourceMappingURL=parts.d.ts.map
