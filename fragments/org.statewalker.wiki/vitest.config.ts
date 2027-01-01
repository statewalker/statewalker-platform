import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    exclude: ["node_modules", "dist", "coverage"],
    // the first index of a runtime takes about 3 s, and more than the default 5 s on a busy runner
    testTimeout: 30_000,
  },
  resolve: {
    conditions: ["source", "import", "module", "default"],
  },
});
