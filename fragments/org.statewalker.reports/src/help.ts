// What the help says of the reports. English here; the other languages are the sidecar's.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { REPORTS_TYPE } from "./api.js";

export const reportsHelp: HelpContribution = {
  topics: [
    {
      id: "reports",
      group: "files",
      title: "Reports from documents",
      text: `View › Reports makes a page from the documents of a collection: a summary, questions and answers, a timeline, a comparison table, a quiz or a mind map. Choose the collection, say what it should be about if you want only a part, and choose what to make. It takes some minutes; you can stop it and go on working.

Each thing a report says has a number: the document and the exact words it rests on. What the documents do not clearly say is left out, and the end of the page tells how many such statements there were, and which documents could not be read.

A report is a Markdown page in the folder \`reports\` of the collection's project; a table is a CSV file too. Change it as any page. When its documents change, the view says so, and **Make again** writes it anew; a page you have changed is kept, and the new one is written beside it.

The button beside a report also saves it as a Word document, a presentation or, for a table, an Excel workbook, beside its page. Such a file no longer changes with the report.

To make something else, write a recipe: a file whose name ends with \`.recipe.md\`, in any project.

\`\`\`
---
title: Open questions
shape: questions
---
The questions these documents leave open, and who could answer each.
\`\`\`

\`shape\` is \`text\`, \`questions\`, \`timeline\`, \`table\`, \`quiz\` or \`map\`.`,
      keywords: [
        "report",
        "summary",
        "quiz",
        "timeline",
        "table",
        "mind map",
        "study guide",
        "faq",
      ],
      views: [REPORTS_TYPE],
      order: 76,
    },
  ],
};
