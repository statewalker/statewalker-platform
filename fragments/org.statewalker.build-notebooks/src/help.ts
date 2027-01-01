// What the help says of notebooks. English here; the other languages are the sidecar's, under
// `help.*`.

import { NewProject } from "@statewalker/fragment.build/api";
import type { HelpContribution } from "@statewalker/system.workbench/api";

export const notebooksHelp: HelpContribution = {
  groups: [{ id: "notebooks", title: "Notebooks", order: 24 }],
  topics: [
    {
      id: "notebooks",
      group: "notebooks",
      order: 10,
      title: "Write a notebook",
      text: `A **notebook** is a Markdown file whose blocks of code run in the page and show their result. **New Project…** in the File menu, under New, makes a project of them: start from **Dashboard** or **Report**.

- A block marked \`js\` or \`ts\` is a cell. \`view(Inputs.range([0, 100]))\` shows a control, \`Plot.plot({ … })\` a chart. Cells that read a value run again when it changes.
- \`\${…}\` in the text shows a value.
- The page is beside the text in the editor, and the whole site, with its menu and its search, in the preview. Both follow each save.
- After \`js\`, \`echo\` shows the code too, and \`run=false\` only shows it.
- A mistake in a cell is in Problems, at its line. What a cell logs is in the preview's console, and a breakpoint in it stops there.`,
      keywords: ["observable", "markdown", "chart", "plot", "cell", "site", "dashboard", "report"],
      commands: [NewProject.id],
    },
    {
      id: "notebook-data",
      group: "notebooks",
      order: 20,
      title: "The data of a notebook",
      text: `\`FileAttachment("data/sales.csv")\` reads a file of the project: \`.csv({ typed: true })\` for rows, \`.json()\`, \`.text()\`, \`.image()\` and others.

- **Made by a script:** \`data/sales.json.ts\` makes \`data/sales.json\` when a page asks for it, and by a schedule. The page reads it as any file.
- **Asked in SQL:** a \`sql\` block asks the tables of the database in the notebook's folder, else the data files there, and \`\${…}\` in it gives it a value of the page. \`sql output=days\` gives the rows to other cells. With \`sql save\` it is asked once, when the site is built, and the page has the answer alone: the way for large files, and for those that \`exclude\` keeps out of the site.
- **Asked of a script:** a page calls the project's own requests with \`fetch("/api/…")\`, answered by the script that is the project's page.
- A cell imports the project's TypeScript with \`import { x } from "./lib/x.ts"\` and a package with \`import x from "npm:x"\`. The site has its packages itself.

Only the code that a cell imports is published. What a script reads, its keys and its own code stay out of the site.`,
      keywords: [
        "csv",
        "json",
        "file",
        "image",
        "FileAttachment",
        "import",
        "npm",
        "fetch",
        "sql",
        "database",
      ],
    },
  ],
};
