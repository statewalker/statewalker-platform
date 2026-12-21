import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    exclude: ["node_modules", "dist", "coverage"],
    testTimeout: 30_000,
    // the scenarios share the hosts' data folder (tests/app/data): one file at a time
    fileParallelism: false,
  },
  resolve: {
    conditions: ["source", "import", "module", "default"],
  },
});
