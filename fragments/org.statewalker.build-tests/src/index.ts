// The test runner (statewalker/statewalker-root#1104): a builder fragment of org.statewalker.build
// whose tasks are a project's test files, run with Vitest itself in a Worker of their own. It runs
// after the project's other builders, once they succeeded. A project has it by its nature (it holds a
// test file) or by its manifest.

import { adapter, defineFragment, provide, Views } from "@statewalker/core.sdk";
import { Build, Builder } from "@statewalker/fragment.build/api";
import { answerLent, instanceStorage, lend } from "@statewalker/fragment.build/builder";
import { Nature, ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID, isTestFile, State, TESTS_PANEL, type TestsState } from "./api.js";
import { commands } from "./commands.js";
import { pipeline } from "./pipeline.js";
import type { server } from "./server.js";
import { views } from "./views.js";

/** Its builder and its nature, as data on their providers: a catalog reads them with no link. */
const BUILDER = { id: ID, title: "Tests", version: "1", last: true };
const NATURE = { id: ID, title: "Tests", fragments: ["org.statewalker.build", ID] };

export default defineFragment({
  id: ID,
  title: "Tests",
  requires: [L10n, Nature, ProjectFiles, Build, Views],
  // the Worker each test file runs in
  bindings: { loader: true, shipped: true },
  client: { source: "../client/client.tsx", components: [TESTS_PANEL] },
  // the project's files, while its server part bundles a test
  answer: answerLent,
  contributes: [
    // its instance, as the runtime: a build is the runtime's own work
    adapter<TestsState, typeof server>(State, (f) => {
      const runtime = f.asRuntime();
      return {
        storage: instanceStorage(runtime),
        run: (files, ...asked) => lend(files, (from) => runtime.server.run(from, ...asked)),
      };
    }),
    provide(Builder, {
      level: "workspace",
      facts: BUILDER,
      create: (workspace) => {
        const state = workspace.requireFor(State, undefined);
        return { ...BUILDER, storage: state.storage, pipeline: (t) => pipeline(t, state) };
      },
    }),
    provide(Nature, {
      level: "workspace",
      facts: NATURE,
      create: () => ({ ...NATURE, detect: ({ paths }) => paths.some(isTestFile) }),
    }),
    ...commands(),
    ...views(),
  ],
});
