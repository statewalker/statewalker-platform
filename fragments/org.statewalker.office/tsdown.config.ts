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
      "src/package.ts",
      "src/make/excel.ts",
      "src/l10n/index.ts",
    ],
    unbundle: true,
    clean: true,
  },
  // the viewers' frame, which another fragment's viewer uses too, in one file
  { ...shared, entry: ["client/frame.tsx"], outDir: "dist/client", clean: false },
]);
