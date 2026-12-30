import { fragmentConfig } from "../../packages/devkit.app.node/src/vitest/index.ts";

const config = await fragmentConfig(import.meta.url, {
  workerd: ["tests/runs.test.ts"],
  testTimeout: 60_000,
  node: { globalSetup: ["tests/setup.ts"] },
});
// not from its archive: a host sets esbuild up in its entry (`useEsbuild`), and the archive holds
// its own copy of that module, which a test does not reach
const { projects = [] } = config.test ?? {};
export default {
  ...config,
  test: {
    ...config.test,
    projects: projects.filter((p) => (p as { test?: { name?: string } }).test?.name !== "archive"),
  },
};
