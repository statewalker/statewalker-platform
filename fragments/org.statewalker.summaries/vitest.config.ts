import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.{ts,tsx}"],
    exclude: ["node_modules", "dist", "coverage"],
  },
  resolve: {
    conditions: ["source", "import", "module", "default"],
  },
});
