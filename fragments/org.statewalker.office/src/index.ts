// Office files: Word documents, Excel workbooks, CSV tables and PowerPoint presentations, each
// opened in a viewer that the client half (client/client.tsx) draws; and the content of Word, Excel,
// PowerPoint and OpenDocument files as documents, read in the runtime. No server half.

import { defineFragment, provide } from "@statewalker/core.sdk";
import { FileContent, MarkdownAdapter } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { DOCUMENT_VIEWER, ID, SHEET_VIEWER, SLIDES_VIEWER } from "./api.js";
import { OFFICE_EXTENSIONS, officeDocument } from "./content/index.js";
import { views } from "./views.js";

export default defineFragment({
  id: ID,
  title: "Office files",
  requires: [FileContent, L10n],
  contributes: [
    ...views(),
    provide(MarkdownAdapter, {
      level: "resource",
      extensions: OFFICE_EXTENSIONS,
      create: (resource) => ({
        async document() {
          const bytes = await resource.require(FileContent).bytes();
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
