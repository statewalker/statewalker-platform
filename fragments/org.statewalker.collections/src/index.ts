// The collections fragment (statewalker/statewalker-root#1195): documents chosen by paths and masks
// under a title, kept as a small file of a project, so it is shared, versioned and moved as any
// file is. No server part: what there is to keep is in the files.

import { defineFragment, provide, Views } from "@statewalker/core.sdk";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import { COLLECTION_PANEL, COLLECTIONS_PANEL, ID } from "./api.js";
import { commands } from "./commands.js";
import { collectionsHelp } from "./help.js";
import { views } from "./views.js";

export default defineFragment({
  id: ID,
  title: "Collections",
  requires: [L10n, Views],
  client: { source: "../client/client.tsx", components: [COLLECTIONS_PANEL, COLLECTION_PANEL] },
  contributes: [
    ...commands(),
    ...views(),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => collectionsHelp }) }),
  ],
});
