import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts", "src/workers.ts", "src/facet.ts"],
  unbundle: true,
  format: ["esm"],
  dts: true,
  sourcemap: true,
  clean: true,
  // `.js` / `.d.ts` to match the `exports` of package.json.
  outExtensions: () => ({ js: ".js", dts: ".d.ts" }),
});
