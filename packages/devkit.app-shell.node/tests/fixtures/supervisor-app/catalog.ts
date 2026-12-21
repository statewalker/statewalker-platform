// The fragment-supervisor test application (tests/fragment-supervisor.test.ts,
// statewalker/statewalker-root#981): no fragment of its own; its host offers the counter, whose
// runtime half is compiled in and whose server half its runtimes install from the archive store.
import { type Application, newCatalog } from "@statewalker/core.kernel";
import counter from "./counter/src/index.js";

export { counterTokens, ID } from "./counter/src/index.js";

export const supervisorApp: Application = {
  id: "org.example.supervisor.app",
  version: "0.0.0",
  title: "Supervisor",
  fragments: [],
};

export const catalog = newCatalog([supervisorApp], [counter]);
