import { defineConfig } from "tsdown";

export default defineConfig({
  entry: [
    "src/index.ts",
    "src/api.ts",
    "src/server.ts",
    "src/runner.ts",
    "src/made.ts",
    "src/steps.ts",
    "src/host.ts",
    "src/keys.ts",
    "src/trace.ts",
    "src/again.ts",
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
