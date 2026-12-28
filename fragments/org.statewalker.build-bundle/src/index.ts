// The server bundle builder (statewalker/statewalker-root#859; the projects ADR's decision 11):
// a builder fragment of org.statewalker.build. A project is built by it when its manifest names
// it (`builders`) or it has its nature (a Worker project: `wrangler.json`, `wrangler.jsonc` or
// `wrangler.toml` at its root). Its engines' state is in its own instance; its server part is the
// package's `./server` entry (the host pairs the halves).

import { adapter, defineFragment, provide } from "@statewalker/core.sdk";
import { Build, Builder } from "@statewalker/fragment.build/api";
import { answerLent, instanceStorage, lend } from "@statewalker/fragment.build/builder";
import { Nature } from "@statewalker/system.files/api";
import { type BuilderState, ID, State } from "./api.js";
import { pipeline } from "./bundle.js";
import type { server } from "./server.js";

/** Its builder and its nature, as data on their providers: a catalog reads them with no link and
 * nothing created. */
const BUILDER = { id: ID, title: "Server bundle", version: "1" };
const NATURE = { id: ID, title: "Server bundle", fragments: ["org.statewalker.build", ID] };

export default defineFragment({
  id: ID,
  title: "Server bundle",
  requires: [Nature, Build],
  // the project's files, while its server part bundles them
  answer: answerLent,
  contributes: [
    // its instance, as the runtime: a build is the runtime's own work
    adapter<BuilderState, typeof server>(State, (f) => {
      const runtime = f.asRuntime();
      return {
        storage: instanceStorage(runtime),
        bundle: (files, output, ...asked) =>
          lend(files, (from) => lend(output, (to) => runtime.server.bundle(from, to, ...asked))),
      };
    }),
    provide(Builder, {
      level: "workspace",
      facts: BUILDER,
      create: (workspace) => {
        const { storage, bundle } = workspace.requireFor(State, undefined);
        return { ...BUILDER, storage, pipeline: (target) => pipeline(target, bundle) };
      },
    }),
    provide(Nature, {
      level: "workspace",
      facts: NATURE,
      create: () => ({
        ...NATURE,
        detect: (project) =>
          ["wrangler.json", "wrangler.jsonc", "wrangler.toml"].some((f) => project.has(f)),
      }),
    }),
  ],
});
