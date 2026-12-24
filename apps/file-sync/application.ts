// The file-sync application (statewalker/statewalker-root#861; the projects ADR's decision 1 and
// decision 15, step 6): peers share folders and keep them in sync, as a configuration of
// fragments. A shared folder is a project (a folder with `.project/manifest.json`, or a declared
// one) in any mount; org.statewalker.file-sync shares it with one peer of an HTTPeers mesh and
// keeps both sides even with git (org.statewalker.git's push and pull over `httpeers://`);
// system.peers lets that peer reach the runtime; PeerShare is beside it, as is the history view.
// The files and the explorer stay, as in every application.

import type { Application } from "@statewalker/core.sdk";
import { ID as COMPARE } from "@statewalker/fragment.compare/api";
import { ID as FILE_SYNC, ShowSync } from "@statewalker/fragment.file-sync/api";
import { ID as GIT } from "@statewalker/fragment.git/api";
import { ID as PEERSHARE } from "@statewalker/fragment.peershare/api";
import { ID as EXPLORER, ShowExplorer } from "@statewalker/system.explorer/api";
import { ID as FILES } from "@statewalker/system.files/api";
import { ID as HELP } from "@statewalker/system.help/api";
import { ID as L10N } from "@statewalker/system.l10n/api";
import { ID as PEERS } from "@statewalker/system.peers/api";
import { ID as WORKBENCH } from "@statewalker/system.workbench/api";

export const fileSyncApp: Application = {
  id: "org.statewalker.app.file-sync",
  version: "1.0.0",
  title: "File sync",
  fragments: [FILES, L10N, WORKBENCH, HELP, EXPLORER, PEERS, GIT, COMPARE, PEERSHARE, FILE_SYNC],
  branding: { title: "File sync", accent: "#0f766e" },
  settings: {},
  // its initial layout: the views its page opens, in order (statewalker-platform#340)
  layout: [{ command: ShowExplorer.id }, { command: ShowSync.id }],
};
