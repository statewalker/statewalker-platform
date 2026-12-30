// The fragment builder (statewalker/statewalker-root#1102): a builder fragment of
// org.statewalker.build that makes, from a project that holds a fragment's sources, the archive a
// running application installs. A project is built by it when its manifest names it
// (`builders`). Its engines' state is in its own instance, and esbuild runs in its server part, the
// package's `./server` entry (the host pairs the halves). It installs nothing: the runtime's
// owner uploads the archive and installs it.

import { adapter, defineFragment, provide } from "@statewalker/core.sdk";
import { Build, Builder } from "@statewalker/fragment.build/api";
import { answerLent, instanceStorage, lend } from "@statewalker/fragment.build/builder";
import { type BuilderState, ID, State } from "./api.js";
import { pipeline } from "./pipeline.js";
import type { server } from "./server.js";

/** Its builder, as data on its provider: a catalog reads it with no link and nothing created. */
const BUILDER = { id: ID, title: "Fragment", version: "1" };

export default defineFragment({
  id: ID,
  title: "Fragment builder",
  requires: [Build],
  // the Worker that runs a project's definition (src/definition.ts)
  bindings: { loader: true },
  // the project's files, while its server part bundles them
  answer: answerLent,
  contributes: [
    // its instance, as the runtime: a build is the runtime's own work
    adapter<BuilderState, typeof server>(State, (f) => {
      const runtime = f.asRuntime();
      return {
        storage: instanceStorage(runtime),
        half: (files, ...asked) => lend(files, (from) => runtime.server.half(from, ...asked)),
        facts: (index, api) => runtime.server.facts(index, api),
        run: (code) => runtime.server.run(code),
        styles: (files, ...asked) => lend(files, (from) => runtime.server.styles(from, ...asked)),
      };
    }),
    provide(Builder, {
      level: "workspace",
      facts: BUILDER,
      create: (workspace) => {
        const { storage, ...built } = workspace.requireFor(State, undefined);
        return { ...BUILDER, storage, pipeline: (target) => pipeline(target, built) };
      },
    }),
  ],
});
