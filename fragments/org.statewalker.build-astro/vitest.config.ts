import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    exclude: ["node_modules", "dist", "coverage"],
    testTimeout: 30_000,
    // the loaded builder's source (src/generated/), when no build made it yet
    globalSetup: ["tests/setup.ts"],
  },
  resolve: {
    conditions: ["source", "import", "module", "default"],
  },
});
