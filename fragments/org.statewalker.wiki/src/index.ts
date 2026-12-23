// The wiki fragment (statewalker/statewalker-platform#313; sandclaw's wiki.core and wiki-viewer):
// every top-level folder of a project is a wiki, its sections the blocks of its Markdown and text
// files in the search fragment's index (statewalker/statewalker-root#862). Its search is a read for
// agents and MCP, and an agent plugin tells every assistant session to search before it reads.
// A change to a wiki's pages re-indexes it in the background, as a job of the runtime's own (its
// Workflow, workflow.ts; its runtime half, background.ts; statewalker-platform#323).

import { defineFragment, provide, Views } from "@statewalker/core.sdk";
import { AgentPlugin, Questions } from "@statewalker/fragment.assistant/api";
import { Search } from "@statewalker/fragment.search/api";
import { ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { adapters } from "./adapters.js";
import { ID } from "./api.js";
import { start } from "./background.js";
import { commands } from "./commands.js";
import { suggest } from "./questions.js";
import { views } from "./views.js";

/** What every agent session is told (sandclaw's wiki system-prompt block). */
export const INSTRUCTIONS =
  "Every top-level folder of a project is a wiki (org.statewalker.wiki/wikis lists them). " +
  "To answer a question about the user's documents, call org.statewalker.wiki/search before " +
  "reading files, then cite each section you use as it is given ([[/<path>#<section>]]).";

export default defineFragment({
  id: ID,
  title: "Wiki",
  // its index is the search fragment's (statewalker/statewalker-root#862)
  requires: [L10n, ProjectFiles, Views, Search],
  // its server part (server.ts, the `./server` entry, with its Workflow, the background
  // re-index) is built apart; the host pairs the two halves
  start,
  client: { source: "../client/client.tsx", components: ["WikiViewer"] },
  contributes: [
    ...adapters(),
    ...views(),
    ...commands(),
    provide(AgentPlugin, {
      level: "workspace",
      create: () => ({ name: "wiki", instructions: INSTRUCTIONS, skills: ["wiki-search"] }),
    }),
    // what a new session can ask about the wikis, from their documents' names
    provide(Questions, {
      level: "workspace",
      create: (workspace) => ({ suggest: (ctx) => suggest(workspace, ctx) }),
    }),
  ],
});
