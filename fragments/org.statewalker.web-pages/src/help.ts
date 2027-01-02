// What the help says of kept pages, pasted text and e-books. English here; the other languages are
// the sidecar's, under `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { AddPage, AddText } from "./api.js";

export const help: HelpContribution = {
  groups: [{ id: "web-pages", title: "Web pages and e-books", order: 22 }],
  topics: [
    {
      id: "web-pages",
      group: "web-pages",
      title: "Web pages and pasted text",
      text: `A web page is kept as a Markdown file: its main text, without menus, pictures and advertisements, with its address and the date it was read. Choose **File › New › Add a Web Page…**, or right-click a folder, and give the address.

- Only public addresses are read, and without your accounts: a page that asks to sign in is not.
- Some pages show their text only once a browser has run their scripts. You are told so: open the page, copy its text, and choose **File › New › Add Pasted Text…**.
- **Read the Page Again**, in the file's context menu, brings the file up to date and tells how many paragraphs were added and removed. If you edited the file, it asks first. A page that did not change leaves the file as it is.

Pasted text becomes a Markdown file too, under the title you give it, or its first line.`,
      keywords: ["url", "link", "address", "article", "paste", "clipboard", "refresh", "source"],
      commands: [AddPage.id, AddText.id],
      related: ["e-books"],
    },
    {
      id: "e-books",
      group: "web-pages",
      title: "E-books",
      text: `The search, the wikis and the assistant read an e-book in the EPUB format (.epub) chapter by chapter, as they read other documents. Upload it as any file. Open it to read it chapter by chapter.

A book protected against copying can't be read, nor one with more than two million characters.`,
      keywords: ["epub", "ebook", "book", "chapter"],
      related: ["web-pages"],
    },
  ],
};
