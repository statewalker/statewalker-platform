// DuckDB for a runtime in a Node process: the package's src/generated/, read from the disk.

import { readFile } from "node:fs/promises";
import type { DuckDbParts } from "./parts.js";

export async function nodeDuckDb(): Promise<DuckDbParts> {
  // from src/engine/ and from dist/engine/ alike
  const get = async (name: string) =>
    WebAssembly.compile(
      await readFile(new URL(`../../src/generated/${name}.wasm`, import.meta.url)),
    );
  const [duckdb, trampolines, parquet, excel, json] = await Promise.all(
    ["duckdb", "trampolines", "parquet", "excel", "json"].map(get),
  );
  return { duckdb, trampolines, extensions: { parquet, excel, json } } as DuckDbParts;
}
