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
      text: `A Word document opens as pages. Click in the text to change it, if you may write the file. The tools under the menu bar and in the Edit, Format and Insert menus set the style, lists and alignment, and add links, pictures and tables. Right-click a table for its rows and columns.

- **Save** (Ctrl+S) writes your changes. Where the application keeps versions, the document as it was before is kept as one.
- If the file changed elsewhere meanwhile, you choose between your version and theirs. If a save could not keep something in the document, it names it and asks first.
- A document closed with unsaved changes has them again when you reopen it in the same browser, also after a reload, for 30 days. Signing out of the browser deletes them.
- Other tools go to a page, zoom, and show or hide the thumbnails.
- **DOCX Editor**, a second editor under **Open With…** in the explorer, also changes headers, footers, footnotes, fonts, colors and the page's size, and finds and replaces words. Long documents are faster to type in there. A document with tracked changes or comments can only be read in it.
- **Comments** and **Tracked changes** show what is in the document.
- The Outline, in the View menu, lists the headings and, under them, small pictures of the pages; a click goes there.
- An assistant can change a document or make one from Markdown when you ask it. You see each change before it is made, and the document as it was is kept as a version. Its changes are not marked as tracked changes.
- The **"…"** menu holds what else can be done with the file, such as its versions.

OpenDocument texts (.odt) and old Word files (.doc) can be read but not changed here. A file that is damaged or protected by a password can't be shown.`,
      keywords: [
        "docx",
        "doc",
        "odt",
        "writer",
        "page",
        "thumbnails",
        "zoom",
        "track changes",
        "edit",
        "save",
        "assistant",
      ],
      views: [`${ID}/document-viewer`, `${ID}/docx-editor`],
      related: ["sheets", "slides"],
    },
    {
      id: "sheets",
      group: "documents",
      title: "Excel workbooks and CSV tables",
      text: `A workbook opens as a grid, with its formulas' values, charts and images, and a tab for each sheet. View › Outline lists the sheets.

A CSV or TSV file shows in the same grid. Its values stay the text they are in the file: "007" is not turned into 7. **Open With…** in the explorer opens it as text.

The grid only shows the file; it doesn't change it. An assistant can set cells and formulas and add rows and sheets when you ask it, or make a workbook from its answer: each table is a sheet. You see each cell before and after, before it is changed. Excel works out what depends on it when it opens the file; until then the formula stands there without a result.`,
      keywords: ["xlsx", "xls", "csv", "tsv", "spreadsheet", "table", "formula", "sheet", "chart"],
      views: [`${ID}/sheet-viewer`],
      related: ["documents"],
    },
    {
      id: "slides",
      group: "documents",
      title: "PowerPoint presentations",
      text: `A presentation opens with its slides one under another. The tools under the menu bar go to a slide, zoom, and show or hide the thumbnails. The Outline, in the View menu, lists the slides by title and, under them, small pictures of them.

**PPTX Editor**, under **Open With…** in the explorer, changes a .pptx file if you may write it:

- The tools and the Edit, Insert and Format menus add, move, hide and delete slides, and add text boxes, shapes, lines, pictures and tables. Right-click a slide at the side, or a thing on the slide, for more.
- The tools of a selected shape stand beside it. Those of a text open from the handle before it.
- The **Format** menu also sets how a slide comes in and how a shape on it is animated.
- Type the speaker notes under the slide. **Present** shows the slides on the whole screen; Escape ends it. It doesn't play transitions and animations; PowerPoint does.
- **Save** (Ctrl+S) writes your changes, and unsaved ones are kept as in Word documents.
- Charts and some other objects show as a box there and stay in the file as they are.

The Presentation Viewer, which opens a file unasked, only shows it. An assistant can replace words on slides and in notes when you ask it, or make a presentation from its answer: each heading begins a slide.`,
      keywords: ["pptx", "ppt", "odp", "slide", "slideshow", "thumbnails", "edit", "notes"],
      views: [`${ID}/slides-viewer`, `${ID}/pptx-editor`],
      related: ["documents"],
    },
  ],
};
