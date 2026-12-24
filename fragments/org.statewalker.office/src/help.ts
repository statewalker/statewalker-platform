// What the help says of the office files' viewers. English here; the other languages are the
// sidecar's, under `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { ID } from "./api.js";

export const officeHelp: HelpContribution = {
  groups: [{ id: "documents", title: "Office documents", order: 20 }],
  topics: [
    {
      id: "documents",
      group: "documents",
      title: "Word documents",
      text: `A Word document opens as pages. The tools under the menu bar go to a page, zoom, and show or hide its thumbnails.

- **Comments** and **Tracked changes** show what is in the document.
- View › Outline lists the headings; a click goes there.
- The **"…"** menu holds what else can be done with the file, such as its versions.

OpenDocument texts (.odt) open too. A file that is damaged or protected by a password can't be shown.`,
      keywords: ["docx", "doc", "odt", "writer", "page", "thumbnails", "zoom", "track changes"],
      views: [`${ID}/document-viewer`],
      related: ["sheets", "slides"],
    },
    {
      id: "sheets",
      group: "documents",
      title: "Excel workbooks and CSV tables",
      text: `A workbook opens as a grid, with its formulas' values, charts and images, and a tab for each sheet. View › Outline lists the sheets.

A CSV or TSV file shows in the same grid. Its values stay the text they are in the file: "007" is not turned into 7. **Open With…** in the explorer opens it as text.

The grid only shows the file; it doesn't change it.`,
      keywords: ["xlsx", "xls", "csv", "tsv", "spreadsheet", "table", "formula", "sheet", "chart"],
      views: [`${ID}/sheet-viewer`],
      related: ["documents"],
    },
    {
      id: "slides",
      group: "documents",
      title: "PowerPoint presentations",
      text: `A presentation opens with its slides one under another. The tools under the menu bar go to a slide, zoom, and show or hide the thumbnails. View › Outline lists the slides by title.

The viewer only shows the file; it doesn't change it.`,
      keywords: ["pptx", "ppt", "odp", "slide", "slideshow", "thumbnails"],
      views: [`${ID}/slides-viewer`],
      related: ["documents"],
    },
  ],
};
