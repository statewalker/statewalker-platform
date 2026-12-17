// The todos fragment (the assistant application, statewalker/statewalker-root#847): the user's
// todo list in its instance, a Todos view, commands agents list and add with (never clear).

import { defineFragment, Views } from "@statewalker/core.kernel";
import { L10n } from "@statewalker/system.l10n/api";
import { ID } from "./api.js";
import { commands, menus } from "./commands.js";
import { server } from "./server.js";
import { views } from "./views.js";

export default defineFragment({
  id: ID,
  version: "1.0.0",
  title: "Todos",
  requires: [L10n, Views],
  server,
  contributes: (f) => [...views(f), ...commands(f), ...menus()],
});
