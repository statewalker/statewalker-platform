// Two versions of a file side by side: the file as it is now, and versions other fragments keep
// (`VersionSource`); and two or three folders in one tree, each file with what became of it
// (overlay.ts). No server half; the client half draws both comparisons (client/).

import { defineFragment, Views } from "@statewalker/core.sdk";
import { FileContent, ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { COMPARISON, FOLDERS, ID } from "./api.js";
import { folderViews } from "./folder-views.js";
import { views } from "./views.js";

export default defineFragment({
  id: ID,
  title: "Compare",
  requires: [FileContent, L10n, ProjectFiles, Views, Workbench],
  contributes: [...views(), ...folderViews()],
  client: { source: "../client/client.tsx", components: [COMPARISON, FOLDERS] },
});
