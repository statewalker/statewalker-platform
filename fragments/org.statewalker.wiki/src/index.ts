// The wiki fragment (statewalker/statewalker-platform#313; sandclaw's wiki.core and wiki-viewer):
// every top-level folder of a project is a wiki, its sections the blocks of its Markdown and text
// files in the search fragment's index (statewalker/statewalker-root#862). Its search is a read for
// agents and MCP, and an agent plugin tells every assistant session to search before it reads.

import { defineFragment, provide, Views } from "@statewalker/core.kernel";
import { AgentPlugin } from "@statewalker/fragment.assistant/api";
import { Search } from "@statewalker/fragment.search/api";
import { ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID } from "./api.js";
import { commands, menus } from "./commands.js";
import { server } from "./server.js";
import { views } from "./views.js";

/** What every agent session is told (sandclaw's wiki system-prompt block). */
export const INSTRUCTIONS =
  "Every top-level folder of a project is a wiki (org.statewalker.wiki/wikis lists them). " +
  "To answer a question about the user's documents, call org.statewalker.wiki/search before " +
  "reading files, then cite each section you use as it is given ([[/<path>#<section>]]).";

export default defineFragment({
  id: ID,
  version: "1.0.0",
  title: "Wiki",
  // its index is the search fragment's (statewalker/statewalker-root#862)
  requires: [L10n, ProjectFiles, Views, Search],
  server,
  client: { source: "../client/client.tsx", components: ["WikiViewer"] },
  contributes: (f) => [
    ...views(f),
    ...commands(f),
    ...menus(),
    provide(AgentPlugin, {
      level: "workspace",
      create: () => ({ name: "wiki", instructions: INSTRUCTIONS, skills: ["wiki-search"] }),
    }),
  ],
});
