import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    // CellB on Node installs fragments only where its operator allows it (core.host installs-switch.ts)
    env: { STATEWALKER_INSTALLS: "on" },
    include: ["tests/**/*.test.ts"],
    exclude: ["node_modules", "dist", "coverage"],
  },
  resolve: {
    conditions: ["source", "import", "module", "default"],
    // workerd provides `cloudflare:workers`; the tests use a stand-in
    alias: {
      "cloudflare:workers": fileURLToPath(
        new URL("./tests/cloudflare-workers.ts", import.meta.url),
      ),
    },
  },
});
