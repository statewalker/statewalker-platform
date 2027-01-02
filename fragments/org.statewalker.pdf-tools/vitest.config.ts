import { fragmentConfig } from "@statewalker/devkit.app.node/vitest";

export default fragmentConfig(import.meta.url, {
  // the Worker's source (src/generated/), when no build made it yet
  node: { globalSetup: ["tests/setup.ts"] },
  workerd: [
    "tests/app.test.ts",
    "tests/found.test.ts",
    "tests/lock.test.ts",
    "tests/pictures.test.ts",
    "tests/scans.test.ts",
    "tests/work.test.ts",
  ],
});
