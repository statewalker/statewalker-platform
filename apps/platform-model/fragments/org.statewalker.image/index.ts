// PROTOTYPE fragment: images. Views only: a fragment may have no server half at all.

import { defineFragment } from "@statewalker/core.kernel";
import { L10n } from "@statewalker/system.l10n/api";
import { FileContent } from "../system.files/api.ts";
import { ID as IMAGE } from "./api.ts";
import { views } from "./views.ts";

export default defineFragment({
  id: IMAGE,
  version: "1.0.0",
  title: "Images",
  requires: [FileContent, L10n],
  contributes: () => [...views()],
});
