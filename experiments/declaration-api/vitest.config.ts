import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts", "fragments/*/tests/**/*.test.{ts,tsx}"],
    testTimeout: 60_000,
  },
  resolve: { conditions: ["source", "import", "module", "default"] },
});
