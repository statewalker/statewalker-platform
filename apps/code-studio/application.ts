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
import { ID as BUILD, ShowProblems } from "@statewalker/fragment.build/api";
import { ID as BUILD_BUNDLE } from "@statewalker/fragment.build-bundle/api";
import { ID as BUILD_FRAGMENT } from "@statewalker/fragment.build-fragment/api";
import { ID as BUILD_MODULES } from "@statewalker/fragment.build-modules/api";
import { ID as CHAT, ShowSessions } from "@statewalker/fragment.chat/api";
import { ID as COMPARE } from "@statewalker/fragment.compare/api";
import { ID as FILE_SYNC } from "@statewalker/fragment.file-sync/api";
import { ID as FOLDER_SYNC } from "@statewalker/fragment.folder-sync/api";
import { ID as GIT, ShowHistory } from "@statewalker/fragment.git/api";
import { ID as MARKDOWN } from "@statewalker/fragment.markdown/api";
import { ID as PEERSHARE } from "@statewalker/fragment.peershare/api";
import { ID as PREVIEW, ShowPreview } from "@statewalker/fragment.preview/api";
import { ID as SEARCH } from "@statewalker/fragment.search/api";
import { ID as TYPESCRIPT } from "@statewalker/fragment.typescript/api";
import { ID as AGENTS } from "@statewalker/system.agents/api";
import { ID as EXPLORER, ShowExplorer } from "@statewalker/system.explorer/api";
import { ID as FILES } from "@statewalker/system.files/api";
import { ID as HELP } from "@statewalker/system.help/api";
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
    // folders kept the same between storages (statewalker-platform#788)
    FOLDER_SYNC,
    // editors: TypeScript and JavaScript on the language service, Markdown beside its preview
    TYPESCRIPT,
    MARKDOWN,
    // builders and the previewer (statewalker/statewalker-root#859)
    BUILD,
    BUILD_BUNDLE,
    BUILD_FRAGMENT,
    BUILD_MODULES,
    PREVIEW,
    // the assistant's chats: agents on the harness (system.agents), else on the user's model provider
    AGENTS,
    ASSISTANT,
    CHAT,
    // history, with checkpoints before agent runs (statewalker/statewalker-root#858)
    GIT,
    COMPARE,
    // full-text search of the projects (statewalker/statewalker-root#862)
    SEARCH,
    // HTTPeers: which peers reach the runtime, PeerShare, a project kept in sync with a peer
    PEERS,
    PEERSHARE,
    FILE_SYNC,
  ],
  branding: { title: "Code studio", accent: "#4f46e5" },
  settings: {},
  // its initial layout: the views its page opens, in order (statewalker-platform#340)
  layout: [
    { command: ShowExplorer.id },
    { command: ShowPreview.id },
    { command: ShowProblems.id },
    { command: ShowHistory.id },
    { command: ShowSessions.id },
  ],
};
