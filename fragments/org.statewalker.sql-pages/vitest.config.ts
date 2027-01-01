import { fragmentConfig } from "../../packages/devkit.app.node/src/vitest/index.ts";

export default fragmentConfig(import.meta.url, {
  workerd: ["tests/commands.test.ts", "tests/actions.test.ts"],
  testTimeout: 60_000,
});
