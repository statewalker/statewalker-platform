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
- Type **/** at the start of a line to choose what to insert there.
- **Properties** stand in lines above the text. Click a name or a value to change it. **Property**, among the tools, adds one.
- In a table, **Tab** goes to the next cell. In a code block, type the language above the code.

**Links**

- Type **[[** and a part of a name to link to a note or a file. After the name, **#** lists the headings of that note; **[[#** lists this note's own. **![** lists the pictures.
- A name that no note has can still be chosen, as **New note**. The note is made when you follow the link and choose **Create note**.
- **Ctrl+K** makes the selected words a link, or changes the link you are in. Type a name to look for, or a web address.
- **Ctrl+click** follows a link. Rest the pointer on a link to see the note it leads to.
- Links are written relative to the note. The setting **Links from the top of the project** writes them from the project's own folder instead.

**Ctrl+E** shows the note as it reads, and Ctrl+E again goes back to writing. While you read, a click follows a link and ticks a task.

To see the Markdown itself, choose **Open With…** on the file in the explorer.`,
      keywords: [
        "markdown",
        "format",
        "bold",
        "table",
        "front matter",
        "link",
        "picture",
        "reading view",
        "task",
      ],
      views: [EDITOR],
    },
  ],
};
