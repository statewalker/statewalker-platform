import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // applications on a host, slower where every package is tested at once
    testTimeout: 30_000,
    environment: "node",
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    exclude: ["node_modules", "dist", "coverage"],
  },
  resolve: {
    conditions: ["source", "import", "module", "default"],
  },
});
