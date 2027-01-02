// What the help says of the PDF tools. English here; the other languages are the sidecar's, under
// `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import {
  ArrangePages,
  CompressPdf,
  FillForm,
  MakeSearchable,
  MergePdfs,
  PagesToPictures,
  PicturesToPdf,
  ProtectPdf,
  RedactPdf,
  SignPdf,
  SplitPdf,
  UnprotectPdf,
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
- **Black Out…** takes words out of a copy: out of its pages, its bookmarks and its properties. What was under the black boxes is not in the file, nor are comments, attachments and earlier versions. Words in scanned pages are not seen: you are told which pages these are. For a part of a page, open the PDF, choose **Mark areas** in the viewer and draw boxes.
- **Make Searchable** is for scans: it makes a copy whose text you can find, mark and copy. The text in the pictures of its pages is recognized and laid over them, unseen: the pages look as before. That takes some seconds a page; you are told when the copy is there. Recognized text has mistakes, and handwriting is not read.
- **Fill Form…** asks for the fields of a form and makes a copy with your answers. The copy can be filled in again, unless you choose that nobody can change the answers. The form's own calculations are not run.
- **Place a Signature…** puts a picture of your signature, a PNG or JPEG file beside the PDF, on a page. To sign by hand, open the PDF, choose **Sign by hand** in the viewer and draw; for an exact place of a picture, choose **Mark areas** and draw a box. This is a picture, not a digital signature: it doesn't prove who signed, or that nothing was changed since.
- **Protect…** makes a copy that only a password opens. Keep the password: it is stored nowhere, and without it nobody opens the copy.
- **Copy without Password…** makes a copy that opens without one, when you know the password.

PNG and JPEG pictures have **Pictures to PDF…**: select them first, and each gets a page.

Pages are written as **3, 1-2, 8-**: page 3, then pages 1 and 2, then page 8 to the last. **9-1** goes backwards.

The assistant can do the same, except for passwords and signatures: "merge these two contracts", "remove page 4 of the report".

The other tools refuse a PDF that is protected: make a copy without its password first. At most 100 MB, 10,000 pages and 500 files are made at once.`,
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
        "password",
        "protect",
        "black out",
        "scan",
        "ocr",
        "searchable",
        "redact",
        "form",
        "fill in",
        "signature",
      ],
      commands: [
        MergePdfs.id,
        ArrangePages.id,
        SplitPdf.id,
        CompressPdf.id,
        PagesToPictures.id,
        PicturesToPdf.id,
        MakeSearchable.id,
        RedactPdf.id,
        FillForm.id,
        SignPdf.id,
        ProtectPdf.id,
        UnprotectPdf.id,
      ],
      order: 90,
    },
  ],
};
