// What the help says of translations. English here; the other languages are the sidecar's, under
// `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { Translate } from "./api.js";

export const translateHelp: HelpContribution = {
  topics: [
    {
      id: "translate",
      group: "files",
      title: "Translate a document",
      text: `The menu of a Word or PowerPoint file (\`.docx\`, \`.pptx\`), a Markdown page, a plain text or subtitles (SRT, WebVTT) in the explorer has **Translate…**. It writes the document in the language you choose as a new file beside it, such as \`offer.de.docx\`. The document itself stays as it is.

Headings, lists, tables, links, pictures, code and formulas stay where they are, and so do the times of subtitles. Only the words change.

In a Word or PowerPoint file, bold words, colours, pictures, tables, headers, notes and slides stay as you made them. Look through the pages before you send the file: other languages need more or less room. Comments, alternative texts, and the numbers and names in a chart's data stay in the old language. So do words that somebody deleted with Track Changes on, until the changes are accepted. A signed file isn't translated, because that would break its signature.

The model that the workspace's owner chose translates it, so the words go where your questions to the assistant go, and count for the same monthly limit. The fast model is good enough for most texts. Choose the strong one for a text that others will read closely.

It works in the background. You can go on, and you are told when the new file is there. A part that the model could not translate stays as it was, and you are told how many there are. What was translated is kept: after a change of the document, only the changed parts are asked for again.

A machine makes mistakes. Read what matters before you send it to somebody.`,
      keywords: [
        "translation",
        "language",
        "localize",
        "subtitles",
        "word",
        "powerpoint",
        "slides",
      ],
      commands: [Translate.id],
    },
  ],
};
