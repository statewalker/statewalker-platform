// The Astro builder (statewalker/statewalker-root#859; the projects ADR's decisions 11 and 14): a
// builder fragment of org.statewalker.build. A project is built by it when its manifest names it
// (`builders`) or it has its nature (an `astro.config.*` at its root). Its engines' state is in
// its own instance.

import { defineFragment, provide } from "@statewalker/core.kernel";
import { Build, Builder } from "@statewalker/fragment.build/api";
import { instanceStorage, stateServer } from "@statewalker/fragment.build/builder";
import { Nature } from "@statewalker/system.files/api";
import { ASTRO_CONFIGS, ID } from "./api.js";
import { pipeline } from "./astro.js";

export default defineFragment({
  id: ID,
  version: "1.0.0",
  title: "Astro site",
  requires: [Nature, Build],
  server: stateServer,
  contributes: (f) => [
    provide(Builder, {
      level: "workspace",
      create: () => ({
        id: ID,
        title: "Astro site",
        version: "1",
        storage: instanceStorage(f),
        pipeline,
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
