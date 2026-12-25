// Office files: Word documents, Excel workbooks, CSV tables and PowerPoint presentations, each
// opened in a viewer that the client half (client/client.tsx) draws; and the content of Word, Excel,
// PowerPoint and OpenDocument files as documents, read in the runtime. No server half.

import { defineFragment, provide } from "@statewalker/core.sdk";
import { FileContent, MarkdownAdapter } from "@statewalker/system.files/api";
import { readBytes } from "@statewalker/system.files/content";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import { DOCUMENT_VIEWER, ID, SHEET_VIEWER, SLIDES_VIEWER } from "./api.js";
import { OFFICE_EXTENSIONS, officeDocument } from "./content/index.js";
import { officeHelp } from "./help.js";
import { views } from "./views.js";

/** The largest file read as a document: its pictures count, and are left out. */
const MAX_SIZE = 100 * 1024 * 1024;

export default defineFragment({
  id: ID,
  title: "Office files",
  requires: [FileContent, L10n],
  contributes: [
    ...views(),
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
  ],
  client: {
    source: "../client/client.tsx",
    components: [DOCUMENT_VIEWER, SHEET_VIEWER, SLIDES_VIEWER],
  },
});
