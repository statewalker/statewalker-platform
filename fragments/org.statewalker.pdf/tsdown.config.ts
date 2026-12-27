import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts", "src/api.ts", "src/server.ts", "src/l10n/index.ts"],
  unbundle: true,
  format: ["esm"],
  dts: true,
  // without the tests: the types of the fragments they use would be written into those' src/
  tsconfig: "tsconfig.build.json",
  sourcemap: true,
  clean: true,
  // `.js` / `.d.ts` to match the `exports` of package.json.
  outExtensions: () => ({ js: ".js", dts: ".d.ts" }),
});
