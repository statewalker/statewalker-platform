// The Research application (statewalker/statewalker-root#1198): questions and reports over documents
// a person chose, as NotebookLM has it. A collection names the documents; a chat rests on it, so
// its agent finds and reads those alone; reports are made from it, every statement with the exact
// words it rests on. No code of its own: which fragments, and where their views stand.

import type { Application } from "@statewalker/core.sdk";
import { ID as ASSISTANT } from "@statewalker/fragment.assistant/api";
import { ID as BUILD } from "@statewalker/fragment.build/api";
import { ID as CHARTS } from "@statewalker/fragment.charts/api";
import { ID as CHAT, ShowSessions, StartChat } from "@statewalker/fragment.chat/api";
import {
  ID as COLLECTIONS,
  COLLECTIONS_TYPE,
  ShowCollections,
} from "@statewalker/fragment.collections/api";
import { ID as COMPARE } from "@statewalker/fragment.compare/api";
import { ID as IMAGE } from "@statewalker/fragment.image/api";
import { ID as MARKDOWN } from "@statewalker/fragment.markdown/api";
import { ID as OCR } from "@statewalker/fragment.ocr/api";
import { ID as OFFICE } from "@statewalker/fragment.office/api";
import { ID as PDF } from "@statewalker/fragment.pdf/api";
import { ID as REPORTS, ShowReports } from "@statewalker/fragment.reports/api";
import { ID as SEARCH } from "@statewalker/fragment.search/api";
import { ID as SUMMARIES } from "@statewalker/fragment.summaries/api";
import { ID as WEB_PAGES } from "@statewalker/fragment.web-pages/api";
import { ID as AGENTS } from "@statewalker/system.agents/api";
import { ID as EXPLORER, ShowExplorer } from "@statewalker/system.explorer/api";
import { ID as FILES } from "@statewalker/system.files/api";
import { ID as HELP } from "@statewalker/system.help/api";
import { ID as JOBS } from "@statewalker/system.jobs/api";
import { ID as L10N } from "@statewalker/system.l10n/api";
import { ID as MEMBERS } from "@statewalker/system.members/api";
import { ID as WORKBENCH } from "@statewalker/system.workbench/api";

export const researchApp: Application = {
  id: "org.statewalker.app.research",
  version: "1.0.0",
  title: "Research",
  fragments: [
    FILES,
    L10N,
    WORKBENCH,
    HELP,
    // who may use the workspace: View > Team, and invitations
    MEMBERS,
    EXPLORER,
    // the documents: each type's viewer, and what gives the search its text
    MARKDOWN,
    IMAGE,
    OFFICE,
    PDF,
    CHARTS,
    // a file an agent wants to change, beside the file as it is
    COMPARE,
    OCR,
    // and web pages, pasted text and e-books
    WEB_PAGES,
    JOBS,
    BUILD,
    SEARCH,
    COLLECTIONS,
    // what each document, folder and collection is about, where an owner turns it on
    SUMMARIES,
    AGENTS,
    ASSISTANT,
    CHAT,
    REPORTS,
  ],
  // a person may choose a style and an accent of their own (Settings, Appearance)
  branding: { title: "Research", accent: "#4338ca", personal: { styles: true, accent: true } },
  settings: {},
  // its initial layout: the chats listed at the start and a new one in the middle, documents and
  // reports opening beside it; the collections with the files behind them at the start, and what is
  // made at the end, each one name away
  frame: "assistant",
  layout: [
    { command: ShowSessions.id, zone: "column" },
    { command: StartChat.id },
    { command: ShowCollections.id, place: { zone: "side", width: 340 } },
    { command: ShowExplorer.id, place: { beside: COLLECTIONS_TYPE, side: "tab" } },
    { command: ShowReports.id, place: { zone: "aside", width: 340 } },
  ],
};
