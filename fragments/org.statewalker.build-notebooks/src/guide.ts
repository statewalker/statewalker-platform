// How a notebook is written, for an agent (statewalker/statewalker-root#1173): a skill, read before it
// writes one, in this application and over MCP alike. tests/guide.test.ts builds its example.

import type { AgentSkill } from "@statewalker/fragment.assistant/api";
import { Build, ListProblems, NewProject } from "@statewalker/fragment.build/api";
import { WriteFile } from "@statewalker/system.files/api";
import { ID } from "./api.js";

/** The guide's example, whole: a notebook that works. */
export const EXAMPLE = `# Rain in Paris

\${days.length} days, \${d3.sum(days, (d) => d.rain)} mm in all.

\`\`\`js
const days = await FileAttachment("rain.csv").csv({ typed: true });
\`\`\`

\`\`\`js
const least = view(Inputs.range([0, 20], { label: "At least (mm)", value: 0, step: 1 }));
\`\`\`

\`\`\`js
Plot.plot({
  y: { label: "Rain (mm)" },
  marks: [
    Plot.rectY(days.filter((d) => d.rain >= least), { x: "day", y: "rain", interval: "day" }),
    Plot.ruleY([0]),
  ],
})
\`\`\`
`;
export const EXAMPLE_DATA = "day,rain\n2026-03-01,4\n2026-03-02,0\n2026-03-03,12\n";

export const GUIDE = `# Notebooks

A notebook is a Markdown file. Its blocks of code are cells, which run in the reader's browser. The notebooks of a project are a site with a menu.

1. The project. Take one that has notebooks, or make one from a template with ${NewProject.id}, or write \`<folder>/.project/manifest.json\` with {"name": "rain", "builders": [{"id": "${ID}"}]}. A folder \`notebooks\` in a project does the same with no entry.
2. The files, with ${WriteFile.id}: \`<folder>/index.md\`, and beside it \`rain.csv\`:

~~~~md
${EXAMPLE}~~~~

~~~~csv
${EXAMPLE_DATA}~~~~

3. Build and look: a command that checks a project does both, when there is one; else ${Build.id} and ${ListProblems.id}. A cell that compiles may still fail as it runs: that shows in the page's console, not in the build.

Cells:
- A block of \`js\`, \`ts\`, \`jsx\` or \`tsx\` runs. The language alone makes a cell: any other language is a sample that only shows.
- A cell that is one expression shows its value, with no \`;\` at its end. A cell of statements shows what it gives to \`display(value)\`.
- What a cell declares at its top (\`const days = …\`) the others read by its name, in any order. Each name is declared once in a notebook. A cell runs again when what it reads changes. Never assign to another cell's variable.
- A cell waits for the promises of the others: \`await\` is needed only in the cell that makes one.
- \`const x = view(input)\` shows an input and gives its value: \`Inputs.range\`, \`select\`, \`text\`, \`toggle\`, \`table\`, \`search\`.
- After the language: \`echo\` shows the code too, \`run=false\` only shows it, \`hidden\` runs it and shows nothing.
- \`\${…}\` in the text shows a value, and follows it.
- There without an import: \`d3\`, \`Plot\` (Observable Plot), \`Inputs\`, \`html\`, \`svg\`, \`tex\`, \`md\`, \`FileAttachment\`, \`width\`, \`now\`, \`invalidation\`. Blocks of \`tex\`, \`dot\` and \`mermaid\` draw a formula or a diagram.
- \`Plot.barY\` is for names, \`Plot.rectY\` with an \`interval\` for dates: \`typed: true\` makes dates of them.
- This is no page of React or of a server: no \`require\`, no Node, no \`export\`.

Data:
- \`FileAttachment("rain.csv")\` takes a path from the notebook's own folder, written as it is, never made of parts: \`.csv({ typed: true })\`, \`.json()\`, \`.text()\`, \`.image()\`, \`.url()\`.
- An image in the text: \`![Rain](rain.png)\`.
- Rows asked in SQL (DuckDB's), where this application has SQL on data files: a \`sql\` block asks the tables of the first \`.database.json\` in the notebook's folder, else the data files there, each a table named as its file: \`select day, rain from rain where rain >= \${least}\`. It shows its rows; \`sql output=wet\` gives them to other cells as \`wet\`. \`sql database=../data/shop.database.json\` asks another database of the project. \`sql save\` asks once, when the site is built, and publishes the answer alone: for large or private data, with no \`\${…}\` in it. A name of several words stands in double quotes.
- What only a server may do (a key, a database, an address that refuses browsers) belongs to a script of the project, if this application has scripts: it makes the data file, or answers \`fetch("/api/…")\`. Never write a key in a notebook: its readers read it.

Code used by several notebooks: \`import { mm } from "./lib/units.ts"\` in a cell, a file of the project. Packages: \`import confetti from "npm:canvas-confetti@1.9.3"\`, with a version.

The site: \`[Next](next.md)\` leads to another notebook's page. In the manifest's entry, \`title\` names the site and \`pages\` orders its menu: ["index.md", {"name": "Months", "path": "months.md"}].

Write for the reader: say first what the notebook shows, name the units and the source of the data, and keep one idea to a chart.
`;

/** What an agent is told of it at every turn is its one line. */
export const SKILL: AgentSkill = {
  name: "notebooks",
  description:
    "to show data with text, charts and controls (a report, a dashboard, an explanation that runs), write a notebook: a Markdown file whose blocks of code run in its page. Read this before you write or change one.",
  text: GUIDE,
};
