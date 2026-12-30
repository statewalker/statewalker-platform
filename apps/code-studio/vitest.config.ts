import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    testTimeout: 30_000,
    // on CellB in this process, installing and the code of projects are the operator's to turn on
    env: { STATEWALKER_INSTALLS: "on", STATEWALKER_SCRIPTS: "on" },
    // the files build the same Worker (workerd/), and a host must not load it half-written (#568):
    // one file at a time
    fileParallelism: false,
  },
});
