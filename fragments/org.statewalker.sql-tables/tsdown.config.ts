import { defineConfig } from "tsdown";

const shared = {
  format: ["esm"],
  dts: true,
  sourcemap: true,
  // `.js` / `.d.ts` to match the `exports` of package.json.
  outExtensions: () => ({ js: ".js", dts: ".d.ts" }),
} as const;

export default defineConfig([
  {
    ...shared,
    entry: [
      "src/index.ts",
      "src/api.ts",
      "src/server.ts",
      "src/sources.ts",
      "src/moved.ts",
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
    clean: true,
  },
  {
    // the page's engine, for other fragments' client halves; its worker and DuckDB stay too
    ...shared,
    entry: ["client/page-engine.ts"],
    outDir: "dist/client",
    clean: false,
    plugins: [
      {
        name: "beside-the-package",
        transform: (code: string, id: string) =>
          id.endsWith("/client/engine.ts")
            ? code
                .replaceAll('"../src/generated/', '"../../src/generated/')
                .replace('"./engine-worker.js"', '"../../client/engine-worker.js"')
            : null,
      },
    ],
  },
]);
