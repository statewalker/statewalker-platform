// The vector image editor: SVG files drawn by hand. Two halves:
//   - views.ts (the app runtime): the "editor" view for image/svg+xml and its view object;
//   - client/ (the page): `DrawingEditor`, which changes the file's own text and gives the page its
//     tools, layers and properties to draw.

import { defineFragment, provide } from "@statewalker/core.sdk";
import { FileContent } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import { DRAWING_EDITOR, ID } from "./api.js";
import { drawingHelp } from "./help.js";
import { views } from "./views.js";

export default defineFragment({
  id: ID,
  title: "Drawings",
  requires: [FileContent, L10n],
  client: { source: "../client/client.ts", components: [DRAWING_EDITOR] },
  contributes: [
    ...views(),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => drawingHelp }) }),
  ],
});
