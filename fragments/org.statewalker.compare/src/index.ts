// Two versions of a file side by side: the file as it is now, and versions other fragments keep
// (`VersionSource`). No server half; the client half (client/client.tsx) draws the comparison.

import { defineFragment, Views } from "@statewalker/core.sdk";
import { FileContent } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { COMPARISON, ID } from "./api.js";
import { views } from "./views.js";

export default defineFragment({
  id: ID,
  title: "Compare",
  requires: [FileContent, L10n, Views, Workbench],
  contributes: views(),
  client: { source: "../client/client.tsx", components: [COMPARISON] },
});
