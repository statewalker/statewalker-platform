import { defineConfig } from "tsdown";

export default defineConfig({
  entry: [
    "src/index.ts",
    "src/api.ts",
    "src/server.ts",
    "src/sources.ts",
    "src/statements.ts",
    "src/engine/index.ts",
    "src/engine/node.ts",
    "src/engine/workerd.ts",
    "src/l10n/index.ts",
  ],
  plugins: [
    {
      // DuckDB stays where they are made (scripts/engine.ts), 40 MB once in the package
      name: "duckdb-stays",
      resolveId: (source: string) =>
        source.startsWith("../generated/")
          ? { id: source.replace("../generated/", "../../src/generated/"), external: true }
          : null,
    },
  ],
  unbundle: true,
  format: ["esm"],
  dts: true,
  sourcemap: true,
  clean: true,
  // `.js` / `.d.ts` to match the `exports` of package.json.
  outExtensions: () => ({ js: ".js", dts: ".d.ts" }),
});
