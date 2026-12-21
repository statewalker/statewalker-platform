// The server bundle builder (statewalker/statewalker-root#859; the projects ADR's decision 11):
// a builder fragment of org.statewalker.build. A project is built by it when its manifest names
// it (`builders`) or it has its nature (a Worker project: `wrangler.json`, `wrangler.jsonc` or
// `wrangler.toml` at its root). Its engines' state is in its own instance.

import { adapter, defineFragment, provide } from "@statewalker/core.kernel";
import { Build, Builder } from "@statewalker/fragment.build/api";
import { instanceStorage, stateServer } from "@statewalker/fragment.build/builder";
import { Nature } from "@statewalker/system.files/api";
import { type BuilderState, ID, State } from "./api.js";
import { pipeline } from "./bundle.js";

export default defineFragment({
  id: ID,
  version: "1.0.0",
  title: "Server bundle",
  requires: [Nature, Build],
  server: stateServer,
  contributes: () => [
    // its instance's storage, as the runtime: a build is the runtime's own work
    adapter<BuilderState, typeof stateServer>(State, (f) => ({
      storage: instanceStorage(f.asRuntime()),
    })),
    provide(Builder, {
      level: "workspace",
      create: (workspace) => ({
        id: ID,
        title: "Server bundle",
        version: "1",
        storage: workspace.require(State).storage,
        pipeline,
      }),
    }),
    provide(Nature, {
      level: "workspace",
      create: () => ({
        id: ID,
        title: "Server bundle",
        fragments: ["org.statewalker.build", ID],
        detect: (project) =>
          ["wrangler.json", "wrangler.jsonc", "wrangler.toml"].some((f) => project.has(f)),
      }),
    }),
  ],
});
