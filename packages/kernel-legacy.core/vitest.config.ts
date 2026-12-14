import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["tests/**/*.test.ts"],
    exclude: ["node_modules", "dist", "coverage"],
  },
  resolve: {
    conditions: ["source", "import", "module", "default"],
    // The Workers runtime's module, for tests of src/worker.ts in Node.
    alias: {
      "cloudflare:workers": new URL("./tests/fakes/cloudflare-workers.ts", import.meta.url)
        .pathname,
    },
  },
});
