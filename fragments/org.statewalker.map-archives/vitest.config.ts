import { fragmentConfig } from "@statewalker/devkit.app.node/vitest";

// no store for big files where a fragment is installed from its archive
export default fragmentConfig(import.meta.url, {
  workerd: ["tests/app.test.ts"],
  archive: false,
});
