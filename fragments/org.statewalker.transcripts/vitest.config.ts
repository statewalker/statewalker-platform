import { fragmentConfig } from "@statewalker/devkit.app.node/vitest";

export default fragmentConfig(import.meta.url, {
  // the Workers' sources (src/generated/) and the speech model, when they are not there yet
  node: { globalSetup: ["tests/setup.ts"] },
  workerd: ["tests/app.test.ts"],
});
