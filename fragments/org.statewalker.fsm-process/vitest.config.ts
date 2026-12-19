import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    exclude: ["node_modules", "dist", "coverage"],
    // fsm-charts' `source` export is TypeScript: Vite transforms it, as it does the workspace's
    server: { deps: { inline: ["@statewalker/fsm-charts"] } },
  },
  resolve: {
    conditions: ["source", "import", "module", "default"],
  },
});
