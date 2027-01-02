import { defineConfig } from "tsdown";

export default defineConfig({
  entry: [
    "src/index.ts",
    "src/api.ts",
    "src/server.ts",
    "src/ranges.ts",
    "src/ranges-worker.ts",
    "src/background.ts",
    "src/background-server.ts",
    "src/l10n/index.ts",
  ],
  unbundle: true,
  format: ["esm"],
  dts: true,
  sourcemap: true,
  clean: true,
  // `.js` / `.d.ts` to match the `exports` of package.json.
  outExtensions: () => ({ js: ".js", dts: ".d.ts" }),
});
