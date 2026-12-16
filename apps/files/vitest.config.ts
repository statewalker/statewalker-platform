import { defineConfig } from "vitest/config";

/**
 * Seam 2 of the app runtimes (statewalker/statewalker-root#736): `pnpm test:seam2` runs it, on CellB
 * on Node, after kernel-legacy.core is built. `pnpm test` runs every other test.
 */
const SEAM2_SUITE = ["tests/app-runtime.cellb-node.test.ts"];
const seam2Suite = process.env.FILES_SUITE === "seam2";

export default defineConfig({
  test: {
    include: seam2Suite ? SEAM2_SUITE : ["tests/**/*.test.ts", "fragments/**/*.test.ts"],
    exclude: ["**/node_modules/**", ...(seam2Suite ? [] : SEAM2_SUITE)],
    // The browser tests start a server and Chromium once per file.
    testTimeout: 30_000,
    hookTimeout: 60_000,
    env: {
      // The app @statewalker/app-shell.node builds and launches: this one.
      STATEWALKER_APP_ROOT: import.meta.dirname,
      // Chromium takes its language from the environment, and the app translates itself to it
      // (system.l10n): on a French machine the tests would see French labels. Pin English.
      LANG: "en_US.UTF-8",
      LANGUAGE: "en",
      LC_ALL: "en_US.UTF-8",
    },
  },
});
