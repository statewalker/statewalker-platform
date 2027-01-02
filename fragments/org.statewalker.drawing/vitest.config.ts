import { fragmentConfig } from "@statewalker/devkit.app.node/vitest";

export default fragmentConfig(import.meta.url, {
  workerd: [
    "tests/app.test.ts",
    "tests/shapes.test.ts",
    "tests/tiles.test.ts",
    "tests/views.test.ts",
  ],
});
