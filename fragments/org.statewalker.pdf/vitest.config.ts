import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    exclude: ["node_modules", "dist", "coverage"],
    // the reader's source (src/generated/), when no build made it yet
    globalSetup: ["tests/setup.ts"],
  },
  resolve: {
    conditions: ["source", "import", "module", "default"],
  },
});
