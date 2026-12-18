// The search fragment (statewalker/statewalker-root#862; ADR projects-natures-builders-and-history,
// decision 12): full-text search of the projects' files on statewalker-search's indexer, one index
// per project in the fragment instance's own SQLite storage, fed by the change stream and filtered
// per caller at query time. Its search is a command for people, views, agents and MCP; the wiki
// keeps its index here. There is no symbol index: an editor gets symbols from its language service.

import { defineFragment, Views } from "@statewalker/core.kernel";
import { ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID, SEARCH_PANEL } from "./api.js";
import { commands, menus } from "./commands.js";
import { server } from "./server.js";
import { views } from "./views.js";

export default defineFragment({
  id: ID,
  version: "1.0.0",
  title: "Search",
  requires: [L10n, ProjectFiles, Views],
  server,
  client: { source: "../client/client.tsx", components: [SEARCH_PANEL] },
  contributes: (f) => [...commands(f), ...menus(), ...views()],
});
