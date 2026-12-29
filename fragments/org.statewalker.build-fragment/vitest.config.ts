import { fragmentConfig } from "../../packages/devkit.app.node/src/vitest/index.ts";

export default fragmentConfig(import.meta.url, {
  // the platform's modules and texts (src/generated/), when no build made them yet
  node: { globalSetup: ["tests/setup.ts"] },
});
