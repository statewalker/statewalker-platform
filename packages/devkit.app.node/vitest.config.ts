import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // the preset's fragment runs its tests with its own configuration (tests/vitest-preset.test.ts)
    exclude: ["node_modules", "dist", "coverage", "tests/fixtures/preset-fragment"],
  },
  resolve: {
    conditions: ["source", "import", "module", "default"],
  },
});
