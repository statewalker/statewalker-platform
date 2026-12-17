// PROTOTYPE fragment: images. Views only: a fragment may have no server half at all.

import { defineFragment } from "@statewalker/core.kernel";
import { FileContent } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID as IMAGE } from "./api.js";
import { views } from "./views.js";

export default defineFragment({
  id: IMAGE,
  version: "1.0.0",
  title: "Images",
  requires: [FileContent, L10n],
  contributes: () => [...views()],
});
