// PROTOTYPE fragment: the FSM process engine (statewalker-root#783, ADR
// fsm-process-engine-as-fragment). Its instance holds the app runtime's engine (a stand-in until
// `@statewalker/fsm-process.core` is on npm, #785); its view types are the explorer's panels,
// opened per principal from the View menu; its commands give agents and the JSON API the engine's
// acts, granted by the caller's level on the app runtime.

import { defineFragment, Views } from "@statewalker/core.kernel";
import { ID } from "./api.ts";
import { commands, menus } from "./commands.ts";
import { server } from "./server.ts";
import { views } from "./views.ts";

export default defineFragment({
  id: ID,
  version: "0.1.0",
  title: "Processes",
  requires: [Views],
  server,
  contributes: (f) => [...views(f), ...commands(f), ...menus()],
});
