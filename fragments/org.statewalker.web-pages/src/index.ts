// Web pages, pasted text and e-books as documents of a project. A page's main text, or a text a
// person pastes, is kept as a Markdown file, which every other fragment reads as any (commands.ts);
// an e-book stays the file it is, read by chapters (epub.ts) and shown so (reader.ts, client.ts). No server part: a page is read once,
// when someone asks.

import { Access, defineFragment, provide } from "@statewalker/core.sdk";
import { FileContent, MarkdownAdapter } from "@statewalker/system.files/api";
import { readBytes } from "@statewalker/system.files/content";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource, Workbench } from "@statewalker/system.workbench/api";
import { EBOOK_READER, ID, PageSource } from "./api.js";
import { commands } from "./commands.js";
import { fileActions } from "./file-actions.js";
import { help } from "./help.js";
import { EPUB, reader } from "./reader.js";
import { networkSource } from "./source.js";

/** The largest e-book read: its pictures count, and are left out. */
const MAX_SIZE = 100 * 1024 * 1024;

export default defineFragment({
  id: ID,
  title: "Web pages and e-books",
  requires: [Access, FileContent, L10n, Workbench],
  client: { source: "client.ts", components: [EBOOK_READER] },
  contributes: [
    ...commands(),
    ...reader(),
    fileActions(),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => help }) }),
    // another fragment's takes its place
    provide(PageSource, { level: "workspace", priority: -100, create: networkSource }),
    provide(MarkdownAdapter, {
      level: "resource",
      ...EPUB,
      create: (resource) => ({
        async document() {
          const bytes = await readBytes(resource.require(FileContent), MAX_SIZE);
          if (!bytes) return undefined;
          const { epubDocument } = await import("./epub.js");
          return epubDocument(resource.path.split("/").pop() ?? resource.path, bytes);
        },
      }),
    }),
  ],
});
