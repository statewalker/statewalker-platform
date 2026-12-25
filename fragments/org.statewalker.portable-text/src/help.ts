// What the help says of the rich text editor. In English alone: the fragment has no sidecar.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { EDITOR } from "./views.js";

export const richTextHelp: HelpContribution = {
  groups: [{ id: "notes", title: "Notes", order: 30 }],
  topics: [
    {
      id: "writing",
      group: "notes",
      order: -1,
      title: "Writing a note",
      text: `A Markdown file opens as text you edit in place. It is saved as Markdown when you stop typing; what you don't change stays as it was in the file.

- The tools above the page make headings, lists, quotes, tables and code blocks. Each one shows its key.
- **Ctrl+K** makes the selected words a link. **Ctrl+click** follows a link.
- **Properties** stand in lines above the text. Click a name or a value to change it. **Property**, among the tools, adds one.
- In a table, **Tab** goes to the next cell. In a code block, type the language above the code.

**Ctrl+E** shows the note as it reads, and Ctrl+E again goes back to writing. While you read, a click follows a link and ticks a task.

To see the Markdown itself, choose **Open With…** on the file in the explorer.`,
      keywords: ["markdown", "format", "bold", "table", "front matter", "reading view", "task"],
      views: [EDITOR],
    },
  ],
};
