// The code studio (statewalker/statewalker-root#860; the projects ADR's decision 1 and decision
// 15, step 5): the platform rebuild of cellb.dev's sandbox, as a configuration of fragments. A
// project is a folder with `.project/manifest.json` (or a declared one) in any mount, edited in
// the explorer and the editors (the TypeScript editor, on its language service: there is no
// symbol index), built by the builders (server bundles, client modules) into its output folder,
// previewed on a session origin of its own, kept in git with checkpoints before every agent run,
// searched, and shared over HTTPeers (system.peers, PeerShare, file-sync). The assistant's chats
// work on it with the tools fragments expose to agents, on statewalker-ai's harness wherever the
// host runs it (system.agents, statewalker/statewalker-root#942). Every fragment uses the workbench's menus,
// dock panels, dialogs, notifications and settings. SandClaw's branding comes later.

import type { Application } from "@statewalker/core.sdk";
import { ID as ASSISTANT } from "@statewalker/fragment.assistant/api";
import { ID as BUILD, PROBLEMS_TYPE, ShowProblems } from "@statewalker/fragment.build/api";
import { ID as BUILD_BUNDLE } from "@statewalker/fragment.build-bundle/api";
import { ID as BUILD_FRAGMENT } from "@statewalker/fragment.build-fragment/api";
import { ID as BUILD_MODULES } from "@statewalker/fragment.build-modules/api";
import { ID as BUILD_NOTEBOOKS } from "@statewalker/fragment.build-notebooks/api";
import { ID as BUILD_TESTS, ShowTests } from "@statewalker/fragment.build-tests/api";
import { ID as CHAT, ShowSessions } from "@statewalker/fragment.chat/api";
import { ID as COLLECTIONS } from "@statewalker/fragment.collections/api";
import { ID as COMPARE } from "@statewalker/fragment.compare/api";
import { ID as DEPLOY } from "@statewalker/fragment.deploy/api";
import { ID as DEVELOPER, ShowStart } from "@statewalker/fragment.developer/api";
import { ID as FILE_SYNC } from "@statewalker/fragment.file-sync/api";
import { ID as FOLDER_SYNC } from "@statewalker/fragment.folder-sync/api";
import { ID as GIT, ShowHistory } from "@statewalker/fragment.git/api";
import { ID as MARKDOWN } from "@statewalker/fragment.markdown/api";
import { ID as MCP_SERVERS } from "@statewalker/fragment.mcp-servers/api";
import { ID as PEERSHARE } from "@statewalker/fragment.peershare/api";
import { ID as PORTABLE_TEXT } from "@statewalker/fragment.portable-text/api";
import { ID as PREVIEW, PREVIEW_TYPE, ShowPreview } from "@statewalker/fragment.preview/api";
import { ID as REPORTS } from "@statewalker/fragment.reports/api";
import { ID as SCRIPTS } from "@statewalker/fragment.scripts/api";
import { ID as SEARCH } from "@statewalker/fragment.search/api";
import { ID as SITES } from "@statewalker/fragment.sites/api";
import { ID as TYPESCRIPT } from "@statewalker/fragment.typescript/api";
import { ID as WIKI } from "@statewalker/fragment.wiki/api";
import { ID as WORKERS } from "@statewalker/fragment.workers/api";
import { ID as AGENTS } from "@statewalker/system.agents/api";
import { ID as EXPLORER, EXPLORER_TYPE, ShowExplorer } from "@statewalker/system.explorer/api";
import { ID as FILES } from "@statewalker/system.files/api";
import { ID as FRAGMENTS } from "@statewalker/system.fragments/api";
import { ID as HELP } from "@statewalker/system.help/api";
import { ID as JOBS } from "@statewalker/system.jobs/api";
import { ID as L10N } from "@statewalker/system.l10n/api";
import { ID as PEERS } from "@statewalker/system.peers/api";
import { ID as WORKBENCH } from "@statewalker/system.workbench/api";

export const codeStudioApp: Application = {
  id: "org.statewalker.app.code-studio",
  version: "1.0.0",
  title: "Code studio",
  fragments: [
    FILES,
    L10N,
    WORKBENCH,
    HELP,
    EXPLORER,
    // what this workspace runs, and more from git repositories (statewalker/statewalker-root#966)
    FRAGMENTS,
    // folders kept the same between storages (statewalker-platform#788)
    FOLDER_SYNC,
    // editors: TypeScript and JavaScript on the language service, Markdown as rich text, or beside
    // its preview
    TYPESCRIPT,
    MARKDOWN,
    PORTABLE_TEXT,
    // builders and the previewer (statewalker/statewalker-root#859)
    BUILD,
    BUILD_BUNDLE,
    BUILD_FRAGMENT,
    BUILD_MODULES,
    // sites of notebooks (statewalker/statewalker-root#1159)
    BUILD_NOTEBOOKS,
    // a project's tests, after its builds (statewalker/statewalker-root#1104)
    BUILD_TESTS,
    PREVIEW,
    // a project's TypeScript files that run on the platform (statewalker/statewalker-root#1143)
    SCRIPTS,
    WORKERS,
    DEPLOY,
    // the assistant's chats: agents on the harness (system.agents), else on the user's model provider
    AGENTS,
    ASSISTANT,
    CHAT,
    // tools of outside MCP servers, for the agents (statewalker/statewalker-root#1191)
    MCP_SERVERS,
    // how the assistant works on a project (statewalker/statewalker-root#1171)
    DEVELOPER,
    // history, with checkpoints before agent runs (statewalker/statewalker-root#858)
    GIT,
    COMPARE,
    // full-text search of the projects (statewalker/statewalker-root#862)
    SEARCH,
    // the documents of a folder asked, and wikis written from files, as jobs, which are built as
    // sites of notebooks (statewalker/statewalker-root#1180)
    WIKI,
    JOBS,
    SITES,
    // chosen documents, which a chat or an agent is held to, and reports made from them
    // (statewalker/statewalker-root#1198)
    COLLECTIONS,
    REPORTS,
    // HTTPeers: which peers reach the runtime, PeerShare, a project kept in sync with a peer
    PEERS,
    PEERSHARE,
    FILE_SYNC,
  ],
  branding: { title: "Code studio", accent: "#4f46e5" },
  settings: {},
  // its initial layout, as development environments have it: the files and their history at the
  // start, the editors in the centre as files open, the running page at the end with the problems
  // and the tests under it, and the chats behind it
  layout: [
    // who has no project yet is asked what they want to make (statewalker/statewalker-root#1235)
    { command: ShowStart.id, args: { empty: true }, place: { zone: "main" } },
    { command: ShowExplorer.id, place: { zone: "side" } },
    { command: ShowHistory.id, place: { beside: EXPLORER_TYPE, side: "tab" } },
    { command: ShowPreview.id, place: { zone: "aside", width: 460 } },
    { command: ShowSessions.id, place: { beside: PREVIEW_TYPE, side: "tab" } },
    { command: ShowProblems.id, place: { zone: "below", height: 240 } },
    { command: ShowTests.id, place: { beside: PROBLEMS_TYPE, side: "tab" } },
  ],
};
