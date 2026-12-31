// Office files: Word documents, Excel workbooks, CSV tables and PowerPoint presentations, each
// opened in a viewer that the client half (client/client.tsx) draws; and the content of Word, Excel,
// PowerPoint and OpenDocument files as documents, read in the runtime. A Word document is edited in
// its viewer; the runtime checks each save and keeps a version before it. Word, Excel and PowerPoint
// files are made from Markdown (`new-document`). No server half.

import { Access, defineFragment, provide } from "@statewalker/core.sdk";
import {
  DocumentEditor,
  FileContent,
  MarkdownAdapter,
  type Pictures,
} from "@statewalker/system.files/api";
import { readBytes } from "@statewalker/system.files/content";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import { DOCUMENT_VIEWER, ID, SHEET_VIEWER, SLIDES_VIEWER } from "./api.js";
import { commands, keepVersion } from "./commands.js";
import { OFFICE_EXTENSIONS, officeDocument } from "./content/index.js";
import { officeHelp } from "./help.js";
import { makeExcel } from "./make/excel.js";
import { makePowerPoint } from "./make/powerpoint.js";
import { views } from "./views.js";
import { editWord, makeWord } from "./word/edit.js";

/** The largest file read as a document: its pictures count, and are left out. */
const MAX_SIZE = 100 * 1024 * 1024;

export default defineFragment({
  id: ID,
  title: "Office files",
  requires: [Access, FileContent, L10n],
  contributes: [
    ...views(),
    ...commands(),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => officeHelp }) }),
    provide(MarkdownAdapter, {
      level: "resource",
      extensions: OFFICE_EXTENSIONS,
      create: (resource) => ({
        async document() {
          const bytes = await readBytes(resource.require(FileContent), MAX_SIZE);
          const name = resource.path.split("/").pop() ?? resource.path;
          return bytes && officeDocument(name, bytes);
        },
      }),
    }),
    // Word's own formats: what is no template is made too
    provide(DocumentEditor, {
      level: "resource",
      extensions: [".docx", ".docm", ".dotx", ".dotm"],
      create(resource) {
        const name = resource.path.split("/").pop() ?? resource.path;
        return {
          edit: (bytes, edits, picture) => editWord(name, bytes, edits, picture),
          ...(/\.docx$/i.test(name)
            ? { make: (markdown: string, picture: Pictures) => makeWord(name, markdown, picture) }
            : {}),
          keep: (run) => keepVersion(resource, run),
        };
      },
    }),
    // workbooks and presentations are made, and not changed
    provide(DocumentEditor, {
      level: "resource",
      extensions: [".xlsx"],
      create: () => ({ make: async (markdown: string) => makeExcel(markdown) }),
    }),
    provide(DocumentEditor, {
      level: "resource",
      extensions: [".pptx"],
      create: () => ({ make: makePowerPoint }),
    }),
  ],
  client: {
    source: "../client/client.tsx",
    components: [DOCUMENT_VIEWER, SHEET_VIEWER, SLIDES_VIEWER],
  },
});
