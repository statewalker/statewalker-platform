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
    entry: ["src/index.ts", "src/api.ts", "src/server.ts", "src/l10n/index.ts"],
    unbundle: true,
    clean: true,
  },
  // a map in a page, drawn on the base maps, which other fragments' views begin with: with WebGL or
  // without, and which of the two
  {
    ...shared,
    entry: ["client/map.ts", "client/simple.ts", "client/look.ts"],
    outDir: "dist/client",
    clean: false,
  },
]);
