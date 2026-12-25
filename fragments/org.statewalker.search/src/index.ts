// The search fragment (statewalker/statewalker-root#862; ADR projects-natures-builders-and-history,
// decision 12): search of the projects' files on statewalker-search's indexer, one index
// per project in the fragment instance's own SQLite storage, fed by the change stream and filtered
// per caller at query time. Its search is a command for people, views, agents and MCP; the wiki
// keeps its index here. There is no symbol index: an editor gets symbols from its language service.
// In the fragment declaration API (ADR fragment-declaration-api, statewalker/statewalker-root#1009):
// one adapter to its server part (a composing one: its indexes act as the runtime), one
// declaration per command, its view's tab with its type; its
// client half draws the view's data (SearchPanel, a React component).

import { defineFragment, setting, settingsGroup, Views } from "@statewalker/core.sdk";
import { ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { SearchIndex, searchIndex } from "./adapter.js";
import { ID, MEANING, SEARCH_PANEL } from "./api.js";
import { commands } from "./commands.js";
import { views } from "./views.js";

export default defineFragment({
  id: ID,
  title: "Search",
  requires: [L10n, ProjectFiles, Views],
  client: { source: "../client/client.tsx", components: [SEARCH_PANEL] },
  // its server part is the `./server` entry (src/server.ts), paired by the host
  // the model of search by meaning, where the application ships one (meaning.ts)
  bindings: { shipped: true },
  settings: { [MEANING]: true },
  contributes: [
    searchIndex(),
    ...commands(),
    ...views(),
    settingsGroup({ id: "search", title: "Search", icon: "search", order: 45 }),
    setting({
      key: MEANING,
      group: "search",
      title: "Search by meaning",
      description:
        "Finds texts that say the same in other words. The texts stay here: no language model or outside service reads them.",
      type: "boolean",
    }),
  ],
  start: (scope) => {
    void scope
      .get(SearchIndex)
      .start()
      .catch((e) => console.error(`${ID}: the indexes were not started:`, e));
    return undefined;
  },
});
