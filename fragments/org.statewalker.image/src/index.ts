// PROTOTYPE fragment: images. Views only, no server half; its client half (client/client.tsx)
// draws the viewer's image, read through the runtime's content route.

import { defineFragment } from "@statewalker/core.kernel";
import { FileContent } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID as IMAGE, IMAGE_VIEWER } from "./api.js";
import { views } from "./views.js";

export default defineFragment({
  id: IMAGE,
  version: "1.0.0",
  title: "Images",
  requires: [FileContent, L10n],
  contributes: () => [...views()],
  client: { source: "../client/client.tsx", components: [IMAGE_VIEWER] },
});
