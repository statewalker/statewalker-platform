import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    // each test starts an application and fills tables on the SQL engine: seconds, more on a busy machine
    testTimeout: 30_000,
    include: ["tests/**/*.test.{ts,tsx}"],
    exclude: ["node_modules", "dist", "coverage"],
  },
  resolve: {
    conditions: ["source", "import", "module", "default"],
  },
});
