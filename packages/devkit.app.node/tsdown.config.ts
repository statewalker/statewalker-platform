import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts", "src/hosts/index.ts", "src/hosts/cellb-server.ts", "src/hosts/invite.ts"],
  unbundle: true,
  format: ["esm"],
  dts: true,
  sourcemap: true,
  clean: true,
  // `.js` / `.d.ts` to match the `exports` of package.json.
  outExtensions: () => ({ js: ".js", dts: ".d.ts" }),
});
