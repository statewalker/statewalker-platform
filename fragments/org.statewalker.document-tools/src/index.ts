// The document-tools fragment's runtime half: PDFs made from Markdown, for system.files'
// `new-document`; documents saved in another format, and several joined into one. Its server part
// (server.ts) has a Worker of its own lay out each PDF.

import { adapter, defineFragment, provide } from "@statewalker/core.sdk";
import { answer } from "@statewalker/fragment.pdf-tools/tools";
import { DocumentEditor, FileContent } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource, Workbench } from "@statewalker/system.workbench/api";
import { ID } from "./api.js";
import { commands } from "./commands.js";
import { fileActions } from "./file-actions.js";
import { toolsHelp } from "./help.js";
import { makePdf } from "./making.js";
import type { server } from "./server.js";
import { DocumentWork, type DocumentWorkApi } from "./tokens.js";

export default defineFragment({
  id: ID,
  title: "Document Tools",
  requires: [FileContent, L10n, Workbench],
  bindings: { loader: "own" },
  // its server part asks for the text and the pictures, and gives back what was made
  answer,
  contributes: [
    ...commands(),
    fileActions(),
    provide(DocumentEditor, {
      level: "resource",
      extensions: [".pdf"],
      create: (resource) => ({
        make: (markdown, picture, look) => makePdf(resource, markdown, picture, look),
      }),
    }),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => toolsHelp }) }),
    // its server part, as the runtime: what it is lent was read as the caller
    adapter<DocumentWorkApi, typeof server>(DocumentWork, (f) => {
      const runtime = f.asRuntime();
      return { run: (file, job) => runtime.server.run(file, job) };
    }),
  ],
});
