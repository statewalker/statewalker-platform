// What the help says of the recognition. English here; the other languages are the sidecar's,
// under `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";

export const ocrHelp: HelpContribution = {
  topics: [
    {
      id: "recognition",
      group: "files",
      title: "Text in pictures and scans",
      text: `The text of scanned PDF pages and of pictures (PNG and JPEG) is recognized, so that Search, the wiki and the assistant find it. Where nothing seems to happen, this application may have no languages for it.

- It works in the background, a few seconds for each page. Until then a file is listed as not read yet.
- The files stay as they are, and stay here: no outside service reads them.
- Recognized text has mistakes: check names and numbers on the page itself. Handwriting is not read.

Turn it off in File › Settings… › Search.`,
      keywords: ["ocr", "scan", "scanned", "picture", "photo", "recognition", "text"],
      order: 65,
    },
  ],
};
