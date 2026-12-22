import { defineConfig } from "vitest/config";

// tests/*.test.ts(x): the contract, the view on the Node host, the panel in jsdom, the texts. The
// end-to-end run against a live homeserver is `node tests/e2e/run.ts`, not part of this.
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/*.test.ts", "tests/*.test.tsx"],
    exclude: ["node_modules", "dist", "coverage"],
  },
  resolve: {
    conditions: ["source", "import", "module", "default"],
  },
});
