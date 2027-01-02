import { fragmentConfig } from "@statewalker/devkit.app.node/vitest";

export default fragmentConfig(import.meta.url, {
  workerd: ["tests/app.test.ts"],
  testTimeout: 30_000,
});
