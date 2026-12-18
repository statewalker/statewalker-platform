// The Astro builder (statewalker/statewalker-root#859; the projects ADR's decisions 11 and 14): a
// builder fragment of org.statewalker.build. A project is built by it when its manifest names it
// (`builders`) or it has its nature (an `astro.config.*` at its root). Its engines' state is in
// its own instance. Its server half also builds in a Worker its host's Worker Loader loads, where
// the host gives one (`bindings: { loader: true }`, src/isolate.ts; statewalker-platform#413).

import { defineFragment, provide } from "@statewalker/core.kernel";
import { Build, Builder } from "@statewalker/fragment.build/api";
import { instanceStorage, stateServer } from "@statewalker/fragment.build/builder";
import { Nature } from "@statewalker/system.files/api";
import { ASTRO_CONFIGS, ID } from "./api.js";
import { pipeline } from "./astro.js";
import { isolateServer } from "./isolate.js";

const server = { ...stateServer, ...isolateServer };

export default defineFragment({
  id: ID,
  version: "1.0.0",
  title: "Astro site",
  requires: [Nature, Build],
  bindings: { loader: true },
  server,
  contributes: (f) => [
    provide(Builder, {
      level: "workspace",
      create: () => ({
        id: ID,
        title: "Astro site",
        version: "1",
        storage: instanceStorage(f),
        pipeline: (target) =>
          pipeline(target, {
            isolated: () => f.server.isolated(),
            build: (project, npm) => f.server.build(project, npm),
          }),
      }),
    }),
    provide(Nature, {
      level: "workspace",
      create: () => ({
        id: ID,
        title: "Astro site",
        fragments: ["org.statewalker.build", ID],
        detect: (project) => ASTRO_CONFIGS.some((c) => project.has(c)),
      }),
    }),
  ],
});
