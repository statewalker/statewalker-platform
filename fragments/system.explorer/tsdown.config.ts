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
    entry: ["src/index.ts", "src/api.ts", "src/l10n/index.ts"],
    unbundle: true,
    clean: true,
  },
  // files of the computer put into a folder, which another fragment's view does too
  { ...shared, entry: ["client/drop-files.ts"], outDir: "dist/client", clean: false },
]);
