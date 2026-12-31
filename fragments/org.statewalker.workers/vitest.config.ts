import { fragmentConfig } from "../../packages/devkit.app.node/src/vitest/index.ts";

// a project's Worker needs a Worker Loader, which plain Node has not, and its Durable Objects run in
// facets of the instance, which one that runs from its archive has not: it is a facet itself
export default fragmentConfig(import.meta.url, {
  workerd: ["tests/worker.test.ts", "tests/sleep.test.ts", "tests/locked.test.ts"],
  archive: false,
  testTimeout: 60_000,
});
