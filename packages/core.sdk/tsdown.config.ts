import { defineConfig } from "tsdown";

export default defineConfig({
  entry: [
    "src/index.ts",
    "src/views.ts",
    "src/a2ui.ts",
    "src/client-half.ts",
    "src/schema.ts",
    "src/archive.ts",
    "src/access/index.ts",
    "src/access/tokens.ts",
    "src/access/peer.ts",
    "src/access/sign-in.ts",
    "src/access/passkey.ts",
    "src/files/index.ts",
    "src/big-files-download.ts",
  ],
  unbundle: true,
  format: ["esm"],
  dts: true,
  sourcemap: true,
  clean: true,
  // `.js` / `.d.ts` to match the `exports` of package.json.
  outExtensions: () => ({ js: ".js", dts: ".d.ts" }),
});
