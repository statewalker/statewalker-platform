// PDF tools: PDFs made of others. The runtime half reads the files and writes the results as the
// person or the agent who asked; its server part has the work done in a Worker of its own, which
// holds nothing but the bytes of the files.

import { adapter, defineFragment, provide } from "@statewalker/core.sdk";
import { AreaTool } from "@statewalker/fragment.pdf/api";
import { FileContent } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource, Workbench } from "@statewalker/system.workbench/api";
import { ID, RedactPdf } from "./api.js";
import { fileActions } from "./file-actions.js";
import { answer } from "./files.js";
import { toolsHelp } from "./help.js";
import { lockCommands } from "./lock-commands.js";
import { pageCommands } from "./page-commands.js";
import { pictureCommands } from "./picture-commands.js";
import { redactCommands } from "./redact-commands.js";
import type { server } from "./server.js";
import { PdfWork, type PdfWorkApi } from "./tokens.js";

export default defineFragment({
  id: ID,
  title: "PDF Tools",
  requires: [FileContent, L10n, Workbench],
  bindings: { loader: true, shipped: true },
  // its server part asks for ranges of the files, and gives back what was made
  answer,
  contributes: [
    ...pageCommands(),
    ...pictureCommands(),
    ...redactCommands(),
    ...lockCommands(),
    fileActions(),
    // boxes drawn in the PDF viewer
    provide(AreaTool, {
      level: "workspace",
      create: (workspace) => ({
        command: RedactPdf.id,
        async labels() {
          const t = await workspace.require(L10n).translator(ID);
          return {
            mark: t("redact.mark", "Mark areas to black out"),
            run: t("action.redact", "Black Out…"),
          };
        },
      }),
    }),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => toolsHelp }) }),
    // its server part, as the runtime: what it is lent was read as the caller
    adapter<PdfWorkApi, typeof server>(PdfWork, (f) => {
      const runtime = f.asRuntime();
      return { run: (file, job) => runtime.server.run(file, job) };
    }),
  ],
});
