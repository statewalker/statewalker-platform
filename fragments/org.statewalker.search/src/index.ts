// The search fragment (statewalker/statewalker-root#862; ADR projects-natures-builders-and-history,
// decision 12): full-text search of the projects' files on statewalker-search's indexer, one index
// per project in the fragment instance's own SQLite storage, fed by the change stream and filtered
// per caller at query time. Its search is a command for people, views, agents and MCP; the wiki
// keeps its index here. There is no symbol index: an editor gets symbols from its language service.
// In the fragment declaration API (ADR fragment-declaration-api, statewalker/statewalker-root#1009):
// one adapter to its server part (a composing one: its indexes act as the runtime), one
// declaration per command, its view's tab with its type; its
// client half draws the view's data (SearchPanel, a React component).

import { defineFragment, Views } from "@statewalker/core.kernel";
import { ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { searchIndex } from "./adapter.js";
import { ID, SEARCH_PANEL } from "./api.js";
import { commands } from "./commands.js";
import { views } from "./views.js";

export default defineFragment({
  id: ID,
  title: "Search",
  requires: [L10n, ProjectFiles, Views],
  client: { source: "../client/client.tsx", components: [SEARCH_PANEL] },
  // its server part is the `./server` entry (src/server.ts), paired by the host
  contributes: [searchIndex(), ...commands(), ...views()],
});
