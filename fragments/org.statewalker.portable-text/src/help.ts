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
      title: "Writing a note in place",
      text: `The editor **Rich Text** shows a Markdown file as it reads, and you write in it. To open a file in it, choose **Rich Text** in the View menu of the Markdown editor, or **Open With…** on the file in the explorer. The setting **Markdown editor** makes it the first choice. A file is saved as Markdown when you stop typing; what you don't change stays as it was in the file.

- The tools above the page make lists, quotes, tables, pictures and code blocks. **Heading 1** to **Heading 6** are in the Format menu. Each one shows its key.
- Type **/** at the start of a line to choose what to insert there.
- **Properties** stand in lines above the text. Click a name or a value to change it. **Property**, among the tools, adds one.
- In a table, **Tab** goes to the next cell. In a code block, type the language above the code.

**Links**

- Type **[[** and a part of a name to link to a note or a file. After the name, **#** lists the headings of that note; **[[#** lists this note's own. **![** lists the pictures, and the notes to show inside this one.
- A name that no note has can still be chosen, as **New note**. The note is made when you follow the link and choose **Create note**.
- **Ctrl+K** makes the selected words a link, or changes the link you are in. Type a name to look for, or a web address.
- A **click** follows a link in the same tab, where Back (Ctrl+Alt+Left) returns; **Ctrl+click** opens it in a new tab. Rest the pointer on a link to see the note it leads to.
- Links are written relative to the note. The setting **Links from the top of the project** writes them from the project's own folder instead.

**Ctrl+E** shows the note as it reads, and Ctrl+E again goes back to writing. While you read, a click follows a link and ticks a task.

To see the Markdown itself, choose **Markdown Text** in the View menu.`,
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
    {
      id: "embeds",
      group: "notes",
      order: 0,
      title: "A note inside another",
      text: `A note can show another one, or the part of it under a heading. Type **![** and a part of its name, then **#** for its headings. In the file it is written as a picture is: \`![Costs](Roof.md#costs)\`.

What is shown follows its own file, and is changed there: click its name to open it. Its links work, its tables and pictures are drawn, and its live cells show their code.

A shown note can show others in turn, three deep and 20 in all, and a long one only its beginning. Beyond that, and for a note that would show itself, only the name stands there.`,
      keywords: ["embed", "transclude", "include", "insert", "section", "reuse"],
      views: [EDITOR],
    },
    {
      id: "views",
      group: "notes",
      order: 0,
      title: "Search results and files inside a note",
      text: `A note can show other files, and what a command finds. Both follow what they show, and you see what you may read yourself.

- **A file**: write it as a picture, on a line of its own, for example \`![The plan](plan.pdf)\`. PDF and Office files are shown to read.
- **What a command finds**: add a code block, type **view** as its language, and name the command and its arguments in it:

\`\`\`
command: org.statewalker.search/search
args: { query: "roof insulation", limit: 5 }
\`\`\`

The button beside it shows the code again, and **Refresh** runs the command again. A command that takes a language model's time, such as a question to the wikis, waits until you choose **Show**. One that changes something is never run from a note.

What would show itself is shown once, and a link stands for the rest. A note shows 20 views at the most, three deep.`,
      keywords: ["embed", "search", "pdf", "view", "live", "query"],
      views: [EDITOR],
    },
    {
      id: "cells",
      group: "notes",
      order: 0,
      title: "Live cells",
      text: `A live cell is a piece of JavaScript in a note, with its result in its place. It runs again when something it uses changes, as in a spreadsheet. Add one with **Live Cell** in the Insert menu, or type **/** at the start of a line.

- **tables.Costs** is the table under the heading "Costs": a list of its rows, by the names of its columns. For a heading of several words, write **tables["Lamp costs"]**.
- **properties.grant** is the property "grant" of the note.
- A name that one cell defines can be used in every other cell of the note.
- **Inputs**, **Plot**, **d3** and **html** are Observable's. For example, **const reserve = view(Inputs.range([0, 30]))** draws a slider whose value the other cells can use.

The button beside a result shows its code. **Code of Cells** in the View menu shows it for all of them. A cell whose language is **js cell echo** always shows it. A code block that is not marked **cell** never runs.

Cells run apart from the page: they can't load anything from the network, and can't reach your other files or your account. In a note from someone you don't trust, a cell could still pass on what that note itself holds. So each note asks before its cells run; to run them as soon as a note opens, turn on **Run the cells of a note** in the settings.`,
      keywords: [
        "observable",
        "javascript",
        "calculate",
        "chart",
        "formula",
        "spreadsheet",
        "notebook",
      ],
      views: [EDITOR],
    },
  ],
};
