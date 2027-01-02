// The wiki fragment (statewalker/statewalker-platform#313; sandclaw's wiki.core and wiki-viewer):
// every top-level folder of a project is a wiki, its sections the blocks of its documents (Markdown,
// text, PDF and Office files) in the search fragment's index (statewalker/statewalker-root#862). Its search is a read for
// agents and MCP, and an agent plugin tells every assistant session to search before it reads.
// A change to a wiki's pages has the search's index follow it in the background (background.ts).

import { defineFragment, provide, Views } from "@statewalker/core.sdk";
import { AgentPlugin, Questions } from "@statewalker/fragment.assistant/api";
import { Search } from "@statewalker/fragment.search/api";
import { ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Findable } from "@statewalker/system.workbench/api";
import { adapters } from "./adapters.js";
import {
  Answers,
  ID,
  ListSnapshots,
  ListWikis,
  SearchWiki,
  ShowWiki,
  WIKI_ANSWER,
  WIKI_VIEWER,
} from "./api.js";
import { answering, answers } from "./ask.js";
import { start } from "./background.js";
import { commands } from "./commands.js";
import { suggest } from "./questions.js";
import { views } from "./views.js";

/** What every agent session is told (sandclaw's wiki system-prompt block). */
export const INSTRUCTIONS =
  "Every top-level folder of a project is a wiki (org.statewalker.wiki/wikis lists them). " +
  "To answer a question about the user's documents, call org.statewalker.wiki/search with `limit` 20 " +
  "and `size` 12000 before reading files, and again with other words if that does not answer. " +
  "Then cite each section you use with its link as `cite` gives it ([<title>](<address>)), after what " +
  "you say from it. " +
  "If you find no answer and a wiki has unread documents (`unread` in the list), say that some " +
  "could not be read.";

export default defineFragment({
  id: ID,
  title: "Wiki",
  // its index is the search fragment's (statewalker/statewalker-root#862)
  requires: [L10n, ProjectFiles, Views, Search],
  // its server part (server.ts, the `./server` entry) is built apart; the host pairs the halves
  start: (ctx) => {
    answering(ctx);
    return start(ctx);
  },
  client: { source: "../client/client.tsx", components: [WIKI_VIEWER, WIKI_ANSWER] },
  contributes: [
    ...adapters(),
    ...views(),
    ...commands(),
    provide(Answers, { level: "workspace", create: answers }),
    provide(AgentPlugin, {
      level: "workspace",
      create: () => ({
        name: "wiki",
        instructions: INSTRUCTIONS,
        tools: [ListWikis.id, SearchWiki.id],
      }),
    }),
    // found by the search and by Ctrl+P
    provide(Findable, {
      level: "workspace",
      create: () => ({
        id: `${ID}/saved`,
        find: async ({ run, texts }, query) => {
          const { snapshots } = await run(ListSnapshots, {});
          const t = await texts(ID);
          const wanted = query.toLowerCase();
          return snapshots
            .filter(({ title }) => title.toLowerCase().includes(wanted))
            .map(({ id, title }) => ({
              title,
              kind: t("found.kind", "Saved answer"),
              icon: "book-marked",
              command: ShowWiki.id,
              args: { snapshot: id },
            }));
        },
      }),
    }),
    // what a new session can ask about the wikis, from their documents' names
    provide(Questions, {
      level: "workspace",
      create: (workspace) => ({ suggest: (ctx) => suggest(workspace, ctx) }),
    }),
  ],
});
