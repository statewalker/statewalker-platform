// The chat application (statewalker/statewalker-platform#313, #762 step 6): sandclaw's chat-mini
// on the platform. The files, the explorer and the viewers (Markdown, images, office files, PDF), plus agent
// sessions (the chat fragment, its turns run by the assistant: each session a harness session of
// its member on statewalker-ai's agents, system.agents, statewalker/statewalker-root#943) and the
// wikis (every top-level folder of a project, searched by the agent).

import type { Application } from "@statewalker/core.sdk";
import { ID as ASSISTANT } from "@statewalker/fragment.assistant/api";
import { ID as BUILD } from "@statewalker/fragment.build/api";
import { ID as CHARTS } from "@statewalker/fragment.charts/api";
import { ID as CHAT, ShowSessions, StartChat } from "@statewalker/fragment.chat/api";
import { ID as COLLECTIONS } from "@statewalker/fragment.collections/api";
import { ID as COMPARE } from "@statewalker/fragment.compare/api";
import { ID as IMAGE } from "@statewalker/fragment.image/api";
import { ID as MARKDOWN } from "@statewalker/fragment.markdown/api";
import { ID as MCP_SERVERS } from "@statewalker/fragment.mcp-servers/api";
import { ID as OCR } from "@statewalker/fragment.ocr/api";
import { ID as OFFICE } from "@statewalker/fragment.office/api";
import { ID as PDF } from "@statewalker/fragment.pdf/api";
import { ID as REPORTS } from "@statewalker/fragment.reports/api";
import { ID as SEARCH } from "@statewalker/fragment.search/api";
import { ID as SITES } from "@statewalker/fragment.sites/api";
import { ID as SUMMARIES } from "@statewalker/fragment.summaries/api";
import { ID as WEB_PAGES } from "@statewalker/fragment.web-pages/api";
import { ShowWiki, ID as WIKI } from "@statewalker/fragment.wiki/api";
import { ID as AGENTS } from "@statewalker/system.agents/api";
import { ID as EXPLORER, ShowExplorer } from "@statewalker/system.explorer/api";
import { ID as FILES } from "@statewalker/system.files/api";
import { ID as HELP } from "@statewalker/system.help/api";
import { ID as JOBS } from "@statewalker/system.jobs/api";
import { ID as L10N } from "@statewalker/system.l10n/api";
import { ID as MEMBERS } from "@statewalker/system.members/api";
import { ID as WORKBENCH } from "@statewalker/system.workbench/api";

export const chatApp: Application = {
  id: "org.statewalker.app.chat",
  version: "1.0.0",
  title: "Chat",
  fragments: [
    FILES,
    L10N,
    WORKBENCH,
    HELP,
    // who may use the workspace: View > Team, and invitations (statewalker-platform#695)
    MEMBERS,
    EXPLORER,
    MARKDOWN,
    IMAGE,
    OFFICE,
    PDF,
    // web pages and pasted text kept as files, and e-books read by chapters
    WEB_PAGES,
    // a table of a file as a chart, in a page or an answer
    CHARTS,
    // a file an agent wants to change, beside the file as it is
    COMPARE,
    // the text of scanned pages and pictures, for the search
    OCR,
    AGENTS,
    ASSISTANT,
    CHAT,
    // tools of outside MCP servers, for the agents (statewalker/statewalker-root#1191)
    MCP_SERVERS,
    // the wikis' index (statewalker/statewalker-root#862)
    SEARCH,
    // documents of one subject, which a chat may rest on
    COLLECTIONS,
    // what each document, folder and collection is about, where an owner turns it on
    SUMMARIES,
    WIKI,
    // sites written from the files (their text through the build fragment's chain), as jobs
    JOBS,
    BUILD,
    SITES,
    // pages made from a collection: summaries, tables, quizzes, mind maps
    REPORTS,
  ],
  // a person may choose a style and an accent of their own (Settings, Appearance)
  branding: { title: "Chat", accent: "#0f766e", personal: { styles: true, accent: true } },
  settings: {},
  // its initial layout: the views its page opens, in order (statewalker-platform#340)
  // the chats listed at the start, a new one in the middle, the files one name away
  frame: "assistant",
  layout: [
    { command: ShowSessions.id, zone: "column" },
    { command: StartChat.id },
    { command: ShowExplorer.id, zone: "side" },
    { command: ShowWiki.id, zone: "aside" },
  ],
};
