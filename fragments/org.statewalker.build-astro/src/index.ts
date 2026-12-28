// The Astro builder (statewalker/statewalker-root#859; the projects ADR's decisions 11 and 14): a
// builder fragment of org.statewalker.build. A project is built by it when its manifest names it
// (`builders`) or it has its nature (an `astro.config.*` at its root). Its engines' state is in
// its own instance. Its server half also builds in a Worker its host's Worker Loader loads, where
// the host gives one (`bindings: { loader: true }`, src/isolate.ts; statewalker-platform#413).
// Its server part is the package's `./server` entry, imported here as a type only: the host pairs
// the halves.

import { adapter, defineFragment, provide } from "@statewalker/core.sdk";
import { Build, Builder } from "@statewalker/fragment.build/api";
import { answerLent, instanceStorage, lend } from "@statewalker/fragment.build/builder";
import { Nature } from "@statewalker/system.files/api";
import { ASTRO_CONFIGS, AstroServer, type AstroServerApi, ID } from "./api.js";
import { pipeline } from "./astro.js";
import type { server } from "./server.js";

/** Its builder and its nature, as data on their providers: a catalog reads them with no link,
 * nothing created and nothing run (ADR fragment-declaration-api, amendment of 2026-12-21). */
const BUILDER = { id: ID, title: "Astro site", version: "1" };
const NATURE = { id: ID, title: "Astro site", fragments: ["org.statewalker.build", ID] };

export default defineFragment({
  id: ID,
  title: "Astro site",
  requires: [Nature, Build],
  bindings: { loader: true },
  // the project's files, while its server part builds the site
  answer: answerLent,
  contributes: [
    // its server part, as the runtime: a build is the runtime's own work
    adapter<AstroServerApi, typeof server>(AstroServer, (f) => {
      const runtime = f.asRuntime();
      return {
        storage: instanceStorage(runtime),
        place: () => runtime.server.place(),
        build: (files, output, outputPath, npm) =>
          lend(files, (from) =>
            lend(output, (to) => runtime.server.build(from, to, outputPath, npm)),
          ),
      };
    }),
    provide(Builder, {
      level: "workspace",
      facts: BUILDER,
      create: (workspace) => {
        const astro = workspace.requireFor(AstroServer, undefined);
        return {
          ...BUILDER,
          storage: astro.storage,
          pipeline: (target) => pipeline(target, astro),
        };
      },
    }),
    provide(Nature, {
      level: "workspace",
      facts: NATURE,
      create: () => ({
        ...NATURE,
        detect: (project) => ASTRO_CONFIGS.some((c) => project.has(c)),
      }),
    }),
  ],
});
