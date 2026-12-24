import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    exclude: ["node_modules", "dist", "coverage"],
    testTimeout: 30_000,
  },
  resolve: {
    conditions: ["source", "import", "module", "default"],
  },
});
