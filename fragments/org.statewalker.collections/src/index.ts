// The collections fragment (statewalker/statewalker-root#1195): documents chosen by paths and masks
// under a title, kept as a small file of a project, so it is shared, versioned and moved as any
// file is. No server part: what there is to keep is in the files.

import { defineFragment, provide, Views } from "@statewalker/core.sdk";
import { ProjectChanges } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource, Workbench } from "@statewalker/system.workbench/api";
import { addTo } from "./add-to.js";
import { COLLECTION_PANEL, COLLECTIONS_PANEL, CollectionsChanged, ID, SUFFIX } from "./api.js";
import { commands } from "./commands.js";
import { collectionsHelp } from "./help.js";
import { views } from "./views.js";

export default defineFragment({
  id: ID,
  title: "Collections",
  requires: [L10n, Views, Workbench],
  client: { source: "../client/client.tsx", components: [COLLECTIONS_PANEL, COLLECTION_PANEL] },
  // a collection is a file: one made by an agent, a chat or by hand shows in the views too
  start: ({ workspace: ws }) =>
    ws.registry.has(ProjectChanges.id)
      ? ws.requireFor(ProjectChanges, undefined).subscribe(({ uris }) => {
          // a folder that went or moved may have held some
          if (uris.some((uri) => uri.endsWith(SUFFIX) || !/\.[^./]+$/.test(uri)))
            ws.publish(CollectionsChanged, {});
        })
      : undefined,
  contributes: [
    ...commands(),
    ...addTo(),
    ...views(),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => collectionsHelp }) }),
  ],
});
