// The Astro builder (statewalker/statewalker-root#859; the projects ADR's decisions 11 and 14): a
// builder fragment of org.statewalker.build. A project is built by it when its manifest names it
// (`builders`) or it has its nature (an `astro.config.*` at its root). Its engines' state is in
// its own instance. Its server half also builds in a Worker its host's Worker Loader loads, where
// the host gives one (`bindings: { loader: true }`, src/isolate.ts; statewalker-platform#413).

import { adapter, defineFragment, provide } from "@statewalker/core.kernel";
import { Build, Builder } from "@statewalker/fragment.build/api";
import { instanceStorage, stateServer } from "@statewalker/fragment.build/builder";
import { Nature } from "@statewalker/system.files/api";
import { ASTRO_CONFIGS, AstroServer, type AstroServerApi, ID } from "./api.js";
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
  contributes: () => [
    // its server part, as the runtime: a build is the runtime's own work
    adapter<AstroServerApi, typeof server>(AstroServer, (f) => {
      const runtime = f.asRuntime();
      return {
        storage: instanceStorage(runtime),
        isolated: () => runtime.server.isolated(),
        build: (project, npm) => runtime.server.build(project, npm),
      };
    }),
    provide(Builder, {
      level: "workspace",
      create: (workspace) => {
        const astro = workspace.require(AstroServer);
        return {
          id: ID,
          title: "Astro site",
          version: "1",
          storage: astro.storage,
          pipeline: (target) => pipeline(target, astro),
        };
      },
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
