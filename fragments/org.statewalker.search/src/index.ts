// The search fragment (statewalker/statewalker-root#862; ADR projects-natures-builders-and-history,
// decision 12): search of the projects' files on statewalker-search's indexer, one index
// per project in the fragment instance's own SQLite storage, filled by steps of the build
// fragment's chain and filtered per caller at query time. Its search is a command for people, views, agents and MCP; the wiki
// keeps its index here. There is no symbol index: an editor gets symbols from its language service.
// In the fragment declaration API (ADR fragment-declaration-api, statewalker/statewalker-root#1009):
// its adapters to its server part (its indexes act as the runtime), one
// declaration per command, its view's tab with its type; its
// client half draws the view's data (SearchPanel, a React component).

import { defineFragment, provide, setting, settingsGroup, Views } from "@statewalker/core.sdk";
import { Products, Step, type StepSpec } from "@statewalker/fragment.build/api";
import { ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import {
  CommandIndex,
  commandIndex,
  indexStore,
  meaning,
  SearchIndex,
  searchIndex,
} from "./adapter.js";
import {
  ID,
  INDEXES_PANEL,
  MEANING,
  PARTS,
  SEARCH_HITS,
  SEARCH_LINES,
  SEARCH_PANEL,
} from "./api.js";
import { commands } from "./commands.js";
import { searchHelp } from "./help.js";
import { followFront } from "./in-front.js";
import { MEANING_STEP, PARTS_STEP, searchSteps, WORDS_STEP } from "./steps.js";
import { views } from "./views.js";

export default defineFragment({
  id: ID,
  title: "Search",
  requires: [L10n, Products, ProjectFiles, Views],
  client: {
    source: "../client/client.tsx",
    components: [SEARCH_PANEL, SEARCH_HITS, SEARCH_LINES, INDEXES_PANEL],
  },
  // its server part is the `./server` entry (src/server.ts), paired by the host
  // the model of search by meaning, where the application ships one (meaning.ts)
  bindings: { shipped: true },
  settings: { [MEANING]: true, [PARTS]: false },
  contributes: [
    indexStore(),
    searchIndex(),
    commandIndex(),
    meaning(),
    // parts of words before the vectors: a search waits for them
    ...[WORDS_STEP, PARTS_STEP, MEANING_STEP].map((id) =>
      provide(Step, {
        level: "workspace",
        create: (ws) => searchSteps(ws).find((step) => step.id === id) as StepSpec,
      }),
    ),
    ...commands(),
    ...views(),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => searchHelp }) }),
    settingsGroup({ id: "search", title: "Search", icon: "search", order: 45 }),
    setting({
      key: MEANING,
      group: "search",
      title: "Search by meaning",
      description:
        "Finds texts that say the same in other words. The texts stay here: no language model or outside service reads them.",
      lacks: {
        text: "This application has no model for it: only the words themselves are found.",
        when: async (workspace) => !(await workspace.requireFor(SearchIndex, undefined).hasModel()),
      },
      type: "boolean",
    }),
    setting({
      key: PARTS,
      group: "search",
      title: "Search by parts of words",
      description:
        "Finds what you type inside longer words too: phone finds smartphones. Its index takes about five times the room of the texts. Turning it off removes it.",
      type: "boolean",
    }),
  ],
  // each time the runtime wakes, or its fragments change
  start: (scope) => {
    void scope
      .get(CommandIndex)
      .ready()
      .catch((e) => console.error(`${ID}: the commands were not indexed:`, e));
    void scope
      .get(SearchIndex)
      .start()
      .catch((e) => console.error(`${ID}: the indexes were not started:`, e));
    return followFront(scope.workspace);
  },
});
