// What the help says of the document tools. English here; the other languages are the sidecar's,
// under `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { ConvertDocuments, JoinDocuments } from "./api.js";

export const toolsHelp: HelpContribution = {
  topics: [
    {
      id: "document-tools",
      group: "files",
      title: "Save documents in another format, and join them",
      text: `The menu of a document in the explorer has **Save in Another Format…**. It writes a new PDF, Word, PowerPoint or Markdown file beside the document, which stays as it is. Select several documents first, and the new files go to a new folder.

**Join into One Document…** is there when you select two documents or more, of any types. They become chapters of one new file, in the order you give. Each begins on a new page, and a PDF can have a table of contents.

Words, headings, lists, tables, and links to web pages and to headings are kept. A link to another file here becomes plain words, and a chart becomes its table. The layout is not, so a Word file becomes a PDF in this application's own look. Of pictures, only those that a Markdown text names are in the new file: PNG and JPEG, and in Word and PowerPoint GIF too.

To put the pages of several PDFs together as they are, use **PDF** and **Merge PDFs…** instead.

You are told what could not be written, such as a picture that was not found or letters the font lacks. PDFs are in Roboto, which has Latin, Greek and Cyrillic letters.

The assistant can do the same: "save these notes as a PDF", "make one Word document of this folder's texts".`,
      keywords: [
        "pdf",
        "word",
        "powerpoint",
        "markdown",
        "convert",
        "export",
        "save as",
        "print",
        "join",
        "combine",
        "chapters",
        "table of contents",
      ],
      commands: [ConvertDocuments.id, JoinDocuments.id],
    },
  ],
};
