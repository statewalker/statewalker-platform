import { fragmentConfig } from "@statewalker/devkit.app.node/vitest";

// not tests/source.test.ts: a server of its own, and Node's network
export default fragmentConfig(import.meta.url, {
  workerd: [
    "tests/app.test.ts",
    "tests/epub.test.ts",
    "tests/html.test.ts",
    "tests/network.test.ts",
  ],
});
