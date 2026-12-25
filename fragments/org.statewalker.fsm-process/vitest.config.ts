import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    exclude: ["node_modules", "dist", "coverage"],
    // each test runs whole runtimes, which takes a busy machine seconds
    testTimeout: 30_000,
    // fsm-charts' `source` export is TypeScript: Vite transforms it, as it does the workspace's
    server: { deps: { inline: ["@statewalker/fsm-charts"] } },
  },
  resolve: {
    conditions: ["source", "import", "module", "default"],
  },
});
