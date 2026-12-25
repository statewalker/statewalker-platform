// PROTOTYPE fragment: Portable Text. A rich-text (WYSIWYG) editor of Markdown files, beside the
// Markdown editor (which shows the source and its preview). Two halves:
//   - views.ts (the app runtime): the "editor" view for text/markdown and its view object;
//   - client.tsx (the page): `RichTextEditor`, on @portabletext/editor, rendered with the page's
//     React (one chunk of the page's build), Markdown in and out through @portabletext/markdown.
// Source: statewalker-platform apps/files fragments/portable-text.

import { defineFragment, provide, setting } from "@statewalker/core.sdk";
import { FileContent } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import { LINKS_FROM_TOP, ID as PORTABLE_TEXT, RICH_TEXT_EDITOR, RUN_CELLS } from "./api.js";
import { richTextHelp } from "./help.js";
import { views } from "./views.js";

export default defineFragment({
  id: PORTABLE_TEXT,
  title: "Rich Text",
  settings: { [LINKS_FROM_TOP]: false, [RUN_CELLS]: false },
  requires: [FileContent, L10n],
  // `cells` and `cell` are the scripts of the frames a note's cells run in, served beside it
  client: {
    source: "../client/client.tsx",
    components: [RICH_TEXT_EDITOR],
    entries: { cells: "../client/cells/run.ts", cell: "../client/cells/show.ts" },
  },
  // those frames' pages (their CSP, their script)
  assets: ["cells.html", "cell.html"],
  contributes: [
    ...views(),
    setting({
      key: LINKS_FROM_TOP,
      group: "files.editors",
      title: "Links from the top of the project",
      description:
        "A link picked while writing a note starts with a / (/Rooms/Lamp.md); else it is relative to the note",
      type: "boolean",
    }),
    setting({
      key: RUN_CELLS,
      group: "files.editors",
      title: "Run the cells of a note",
      description:
        "When a note opens; else each note asks first. Cells run apart from the page, your files and your account",
      type: "boolean",
    }),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => richTextHelp }) }),
  ],
});
