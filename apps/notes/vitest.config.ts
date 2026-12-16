import { defineConfig } from "vitest/config";

/**
 * The tests that run the fragments' server halves on each runtime (statewalker/statewalker-root#279):
 * `pnpm test:runtimes` runs them (@statewalker/app-shell.node/runtimes picks the runtimes,
 * `NOTES_RUNTIMES`), and CI runs them once per runtime. `pnpm test` runs every other test.
 */
const RUNTIME_SUITE = [
  "tests/fragments.e2e.test.ts",
  "tests/tasks.e2e.test.ts",
  "tests/remove-data.e2e.test.ts",
  "tests/lunora.e2e.test.ts",
  "tests/upgrade.e2e.test.ts",
  "tests/upgrade-tabs.e2e.test.ts",
  "tests/move-hosts.e2e.test.ts",
  "tests/secrets.e2e.test.ts",
];
/**
 * Seam 2 of the app runtimes (statewalker/statewalker-root#735, #736, #737): `pnpm test:seam2` runs
 * it, after kernel-legacy.core is built, on each runtime (`tests/app-runtime*.<runtime>.test.ts`), or
 * on those `SEAM2_RUNTIMES` (comma-separated) names, as CI's seam-2 matrix does, one job each.
 */
const SEAM2_RUNTIMES = ["cellb-node", "workerd"];
const seam2Named = process.env.SEAM2_RUNTIMES?.split(",")
  .map((r) => r.trim())
  .filter(Boolean);
for (const r of seam2Named ?? []) {
  if (!SEAM2_RUNTIMES.includes(r)) {
    throw new Error(`SEAM2_RUNTIMES: unknown runtime "${r}" (${SEAM2_RUNTIMES.join(", ")})`);
  }
}
const SEAM2_ALL = SEAM2_RUNTIMES.map((r) => `tests/app-runtime*.${r}.test.ts`);
const SEAM2_SUITE = seam2Named?.length
  ? seam2Named.map((r) => `tests/app-runtime*.${r}.test.ts`)
  : SEAM2_ALL;
const runtimeSuite = process.env.NOTES_SUITE === "runtimes";
const seam2Suite = process.env.NOTES_SUITE === "seam2";

export default defineConfig({
  test: {
    include: runtimeSuite ? RUNTIME_SUITE : seam2Suite ? SEAM2_SUITE : ["tests/**/*.test.ts"],
    exclude: [
      "**/node_modules/**",
      ...(runtimeSuite ? [] : RUNTIME_SUITE),
      ...(seam2Suite ? [] : SEAM2_ALL),
    ],
    // One file at a time there: each starts its runtime's processes (workerd, celld), and the
    // test of a failed wrangler launch counts them.
    fileParallelism: !runtimeSuite,
    // The browser tests start a server and Chromium once per file.
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // Chromium takes its language from the environment, and the app translates itself to it
    // (system.l10n): on a French machine the tests would see French labels. Pin English.
    env: {
      LANG: "en_US.UTF-8",
      LANGUAGE: "en",
      LC_ALL: "en_US.UTF-8",
      // The app @statewalker/app-shell.node builds and launches: this one.
      STATEWALKER_APP_ROOT: import.meta.dirname,
    },
  },
});
