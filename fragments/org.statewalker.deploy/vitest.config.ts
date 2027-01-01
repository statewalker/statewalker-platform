import { fragmentConfig } from "../../packages/devkit.app.node/src/vitest/index.ts";

// a deployed script needs a Worker Loader, which plain Node has not
export default fragmentConfig(import.meta.url, {
  workerd: [
    "tests/deploy.test.ts",
    "tests/alone.test.ts",
    "tests/sleep.test.ts",
    "tests/templates.test.ts",
    "tests/worker.test.ts",
    "tests/visitors.test.ts",
  ],
  // a template's build fetches its packages: 15 s alone, over 60 beside two other suites on CI
  testTimeout: 120_000,
});
