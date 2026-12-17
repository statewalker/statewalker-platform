// PROTOTYPE fragment: the FSM process engine (statewalker-root#783, ADR
// fsm-process-engine-as-fragment). Its instance holds the app runtime's engine (a stand-in until
// `@statewalker/fsm-process.core` is on npm, #785); its view types are the explorer's panels,
// opened per principal from the View menu and drawn by its React client half on the shadcn kit; its commands give agents and the JSON API the engine's
// acts, granted by the caller's level on the app runtime.

import { defineFragment, Views } from "@statewalker/core.kernel";
import { L10n } from "@statewalker/system.l10n/api";
import { EXPLORER_COMPONENTS, ID } from "./api.js";
import { commands, menus } from "./commands.js";
import { server } from "./server.js";
import { views } from "./views.js";

export default defineFragment({
  id: ID,
  version: "0.1.0",
  title: "Processes",
  requires: [L10n, Views],
  server,
  client: { source: "../client/client.tsx", components: Object.values(EXPLORER_COMPONENTS) },
  contributes: (f) => [...views(f), ...commands(f), ...menus()],
});
