// What the help says of the PDF viewer. English here; the other languages are the sidecar's, under
// `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { ID } from "./api.js";

export const pdfHelp: HelpContribution = {
  topics: [
    {
      id: "pdf",
      group: "files",
      title: "PDF files",
      text: `A PDF opens as pages. The tools under the menu bar go to a page, zoom, and show or hide the thumbnails.

- \`Ctrl+F\` finds a word. The arrows beside it go from one match to the next.
- Select text with the mouse, and copy it with \`Ctrl+C\`.
- The Outline, in the View menu, lists the file's bookmarks and, under them, small pictures of the pages; a click goes there.
- The **"…"** menu turns the pages.

A file protected by a password asks for it. The viewer only shows the file; it doesn't change it.`,
      keywords: ["pdf", "page", "thumbnails", "zoom", "find", "bookmark", "rotate", "password"],
      views: [`${ID}/viewer`],
      order: 60,
    },
  ],
};
