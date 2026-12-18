// The client modules builder (statewalker/statewalker-root#859; the projects ADR's decision 11):
// a builder fragment of org.statewalker.build. A project is built by it when its manifest names
// it (`builders`) or it has its nature (a web page: `index.html` at its root). Its engines' state
// is in its own instance.

import { defineFragment, provide } from "@statewalker/core.kernel";
import { Build, Builder } from "@statewalker/fragment.build/api";
import { instanceStorage, stateServer } from "@statewalker/fragment.build/builder";
import { Nature } from "@statewalker/system.files/api";
import { ID } from "./api.js";
import { pipeline } from "./modules.js";

export default defineFragment({
  id: ID,
  version: "1.0.0",
  title: "Client modules",
  requires: [Nature, Build],
  server: stateServer,
  contributes: (f) => [
    provide(Builder, {
      level: "workspace",
      create: () => ({
        id: ID,
        title: "Client modules",
        version: "1",
        storage: instanceStorage(f),
        pipeline,
      }),
    }),
    provide(Nature, {
      level: "workspace",
      create: () => ({
        id: ID,
        title: "Web page",
        fragments: ["org.statewalker.build", ID],
        detect: (project) => project.has("index.html"),
      }),
    }),
  ],
});
