import { fragmentConfig } from "../../packages/devkit.app.node/src/vitest/index.ts";

export default fragmentConfig(import.meta.url, {
  workerd: ["tests/commands.test.ts", "tests/databases.test.ts", "tests/scripts.test.ts"],
  testTimeout: 60_000,
  node: { globalSetup: ["tests/setup.ts"] },
});
