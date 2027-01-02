import { defineConfig } from "tsdown";

export default defineConfig({
  entry: [
    "src/index.ts",
    "src/api.ts",
    "src/l10n/index.ts",
    "src/server.ts",
    "src/host.ts",
    "src/browser.ts",
    "src/mesh/index.ts",
    "src/mesh/libp2p.ts",
  ],
  unbundle: true,
  format: ["esm"],
  dts: true,
  sourcemap: true,
  clean: true,
  // `.js` / `.d.ts` to match the `exports` of package.json.
  outExtensions: () => ({ js: ".js", dts: ".d.ts" }),
});
