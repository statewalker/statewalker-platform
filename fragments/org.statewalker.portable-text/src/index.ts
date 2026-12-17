// PROTOTYPE fragment: Portable Text. A rich-text (WYSIWYG) editor of Markdown files, beside the
// Markdown editor (which shows the source and its preview). Two halves:
//   - views.ts (the app runtime): the "editor" view for text/markdown and its view object;
//   - client.tsx (the page): `RichTextEditor`, on @portabletext/editor, rendered with the page's
//     React (one chunk of the page's build), Markdown in and out through @portabletext/markdown.
// Source: statewalker-platform apps/files fragments/portable-text.

import { defineFragment } from "@statewalker/core.kernel";
import { FileContent } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID as PORTABLE_TEXT, RICH_TEXT_EDITOR } from "./api.js";
import { views } from "./views.js";

export default defineFragment({
  id: PORTABLE_TEXT,
  version: "1.0.0",
  title: "Rich Text",
  requires: [FileContent, L10n],
  client: { source: "../client/client.tsx", components: [RICH_TEXT_EDITOR] },
  contributes: () => views(),
});
