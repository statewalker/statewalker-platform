// What the help says of charts. English here; the other languages are the sidecar's, under `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";

export const chartsHelp: HelpContribution = {
  topics: [
    {
      id: "charts",
      group: "files",
      title: "Charts in a page",
      text: `A page, a note and an answer of the assistant can show a chart of a table: a CSV, TSV or JSON file of the project. In a page, add a code block, type **view** as its language, and write in it:

\`\`\`
command: org.statewalker.charts/chart
args: { file: data/costs.csv, x: month, y: cost, by: room }
\`\`\`

- **file**: the file, from the page's folder. The assistant names it whole: resource://notes/data/costs.csv.
- **x**: the column along the chart; **y**: the column of numbers, or a list of them: [cost, budget].
- **by**: the column whose values become the series, for example one line for each room.
- **kind**: bar, line, area or dot. Without it, names get bars, and dates and numbers get a line.
- **stack: true** puts the bars on each other; **title** is written over the chart.

Only **file** is needed. In place of it, **rows** takes a few rows as they are: [{ room: Kitchen, cost: 40 }, { room: Bath, cost: 25 }].

Point at the chart, or go through it with the arrow keys, to read its numbers. The button over it shows them as a table. **Refresh** reads the file again. A chart takes 5,000 rows, 200 columns, 8 series and 250,000 characters in the columns it draws at the most, and rows with the same **x** are added up, except as dots.`,
      keywords: ["chart", "graph", "plot", "diagram", "csv", "bars", "line"],
      order: 80,
    },
  ],
};
