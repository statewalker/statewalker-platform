// What the help says of the Markdown editor. English here; the other languages are the sidecar's.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { EDITOR } from "./views.js";

export const markdownHelp: HelpContribution = {
  groups: [{ id: "notes", title: "Notes", order: 30 }],
  topics: [
    {
      id: "markdown",
      group: "notes",
      order: -2,
      title: "Writing in Markdown",
      text: `The **Markdown Editor** shows a file's own text, with its preview beside it. **Edit**, **Split** and **Preview** in the View menu choose what is in view.

- The **Format** menu makes headings, lists, quotes and marks. The **Insert** menu adds a table, a code block or a picture. Each entry shows its key.
- **Ctrl+K** makes the selected words a link. Type a part of a file's name and choose it, or type a web address.
- Type **[[** and a part of a name to link to a note or a file. After the name, **#** lists its headings; **[[#** lists this note's own.
- Type **![** and a part of a name to show a picture, or choose **Picture…** in the Insert menu.
- A click in the preview follows a link and ticks a task.

To write in the text as it reads, choose **Rich Text** in the View menu.`,
      keywords: ["markdown", "format", "link", "picture", "image", "preview", "heading", "split"],
      views: [EDITOR],
    },
  ],
};
