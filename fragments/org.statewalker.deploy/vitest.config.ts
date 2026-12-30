import { fragmentConfig } from "../../packages/devkit.app.node/src/vitest/index.ts";

// a deployed script needs a Worker Loader, which plain Node has not
export default fragmentConfig(import.meta.url, {
  workerd: [
    "tests/deploy.test.ts",
    "tests/alone.test.ts",
    "tests/sleep.test.ts",
    "tests/templates.test.ts",
    "tests/visitors.test.ts",
  ],
  testTimeout: 60_000,
});
