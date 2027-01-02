import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    // its tests type and wait as a person does: seconds each, more on a busy machine
    testTimeout: 30_000,
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    exclude: ["node_modules", "dist", "coverage"],
  },
  resolve: {
    conditions: ["source", "import", "module", "default"],
  },
});
