import { defineConfig } from "tsdown";

export default defineConfig({
  entry: [
    "src/index.ts",
    "src/api.ts",
    "src/addresses.ts",
    "src/baseline.ts",
    "src/editor-text.ts",
    "src/breakpoints.ts",
    "src/breakpoint-gutter.ts",
    "src/cells.ts",
    "src/code-help.ts",
    "src/diagrams.ts",
    "src/csv.ts",
    "src/embedded-calls.ts",
    "src/embeds.ts",
    "src/project-paths.ts",
    "src/server.ts",
    "src/code-editor.ts",
    "src/language-server.ts",
    "src/content/index.ts",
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
