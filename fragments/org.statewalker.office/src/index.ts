// Office files: Word documents, Excel workbooks, CSV tables and PowerPoint presentations, each
// opened in a viewer. Views only, no server half; the client half (client/client.tsx) draws them.

import { defineFragment } from "@statewalker/core.sdk";
import { FileContent } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { DOCUMENT_VIEWER, ID, SHEET_VIEWER, SLIDES_VIEWER } from "./api.js";
import { views } from "./views.js";

export default defineFragment({
  id: ID,
  title: "Office files",
  requires: [FileContent, L10n],
  contributes: views(),
  client: {
    source: "../client/client.tsx",
    components: [DOCUMENT_VIEWER, SHEET_VIEWER, SLIDES_VIEWER],
  },
});
