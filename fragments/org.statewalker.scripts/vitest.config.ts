import { fragmentConfig } from "../../packages/devkit.app.node/src/vitest/index.ts";

// a script needs a Worker Loader, which plain Node has not
export default fragmentConfig(import.meta.url, {
  workerd: [
    "tests/runner.test.ts",
    "tests/access.test.ts",
    "tests/ai.test.ts",
    "tests/data.test.ts",
    "tests/loaders.test.ts",
    "tests/page.test.ts",
    "tests/projects.test.ts",
    "tests/runs.test.ts",
    "tests/scheduled.test.ts",
    "tests/sleep.test.ts",
    "tests/sources.test.ts",
    "tests/versions.test.ts",
    "tests/views.test.ts",
    "tests/told.test.ts",
    "tests/waiting.test.ts",
  ],
  testTimeout: 60_000,
  node: { globalSetup: ["tests/setup.ts"] },
});
