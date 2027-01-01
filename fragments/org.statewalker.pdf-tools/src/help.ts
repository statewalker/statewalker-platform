// What the help says of the PDF tools. English here; the other languages are the sidecar's, under
// `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import {
  ArrangePages,
  CompressPdf,
  MergePdfs,
  PagesToPictures,
  PicturesToPdf,
  SplitPdf,
} from "./api.js";

export const toolsHelp: HelpContribution = {
  topics: [
    {
      id: "pdf-tools",
      group: "files",
      title: "Merge, split, arrange and compress PDFs",
      text: `The menu of a PDF in the explorer has an entry **PDF**. Each of its tools makes a new file beside the PDF, which stays as it is.

- **Merge PDFs…**: select two PDFs or more first. The dialog lists them one a line: move the lines to put the files in another order. Links go on working, and each file gets a bookmark with its name.
- **Arrange Pages…** keeps the pages you write, in the order you write them, leaves pages out, and turns them. A page that is left out is not in the new file.
- **Split…** makes a folder with a file for each page, for every so many pages, or for each range.
- **Compress…** makes a smaller copy: its pictures get fewer pixels, its text stays as it is. You are told how much smaller it became.
- **Pages to Pictures…** makes a folder with a PNG or JPEG picture of each page.

PNG and JPEG pictures have **Pictures to PDF…**: select them first, and each gets a page.

Pages are written as **3, 1-2, 8-**: page 3, then pages 1 and 2, then page 8 to the last. **9-1** goes backwards.

The assistant can do the same: "merge these two contracts", "remove page 4 of the report".

A PDF protected with a password is refused. At most 100 MB, 10,000 pages and 500 files are made at once.`,
      keywords: [
        "pdf",
        "merge",
        "combine",
        "split",
        "pages",
        "rotate",
        "extract",
        "compress",
        "pictures",
      ],
      commands: [
        MergePdfs.id,
        ArrangePages.id,
        SplitPdf.id,
        CompressPdf.id,
        PagesToPictures.id,
        PicturesToPdf.id,
      ],
      order: 90,
    },
  ],
};
