// The PeerShare application (statewalker/statewalker-platform#326, #762 step 6): sandclaw's
// PeerShare on the platform. A member shares local HTTP services with Guests they invite, over an
// HTTPeers mesh whose hub is the member's page; a Guest opens each shared Service in an isolated
// session origin of its own. The files and the explorer stay beside it, as in every application.

import type { Application } from "@statewalker/core.sdk";
import { ID as PEERSHARE, ShowSharer } from "@statewalker/fragment.peershare/api";
import { ID as EXPLORER, ShowExplorer } from "@statewalker/system.explorer/api";
import { ID as FILES } from "@statewalker/system.files/api";
import { ID as HELP } from "@statewalker/system.help/api";
import { ID as L10N } from "@statewalker/system.l10n/api";
import { ID as WORKBENCH } from "@statewalker/system.workbench/api";

export const peershareApp: Application = {
  id: "org.statewalker.app.peershare",
  version: "1.0.0",
  title: "PeerShare",
  fragments: [FILES, L10N, WORKBENCH, HELP, EXPLORER, PEERSHARE],
  branding: { title: "PeerShare", accent: "#4f46e5" },
  settings: {},
  // its initial layout: the views its page opens, in order (statewalker-platform#340)
  layout: [{ command: ShowExplorer.id }, { command: ShowSharer.id }],
};
