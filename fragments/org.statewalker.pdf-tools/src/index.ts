// PDF tools: PDFs made of others. The runtime half reads the files and writes the results as the
// person or the agent who asked; its server part has the work done in a Worker of its own, which
// holds nothing but the bytes of the files.

import { adapter, defineFragment, provide } from "@statewalker/core.sdk";
import { PageTools } from "@statewalker/fragment.pdf/api";
import { FileContent } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource, Workbench } from "@statewalker/system.workbench/api";
import { ID, RedactPdf, SignPdf } from "./api.js";
import { fileActions } from "./file-actions.js";
import { answer } from "./files.js";
import { formCommands } from "./form-commands.js";
import { toolsHelp } from "./help.js";
import { lockCommands } from "./lock-commands.js";
import { pageCommands } from "./page-commands.js";
import { pictureCommands } from "./picture-commands.js";
import { redactCommands } from "./redact-commands.js";
import { scanCommands, steps } from "./scans.js";
import type { server } from "./server.js";
import { PdfWork, type PdfWorkApi, ScanJobs, type ScanJobsApi } from "./tokens.js";

export default defineFragment({
  id: ID,
  title: "PDF Tools",
  requires: [FileContent, L10n, Workbench],
  bindings: { loader: "own", shipped: true },
  // its server part asks for ranges of the files, and gives back what was made
  answer,
  steps,
  contributes: [
    ...pageCommands(),
    ...pictureCommands(),
    ...redactCommands(),
    ...formCommands(),
    ...lockCommands(),
    ...scanCommands(),
    fileActions(),
    // what is drawn on the pages in the PDF viewer
    provide(PageTools, {
      level: "workspace",
      create: (workspace) => ({
        async tools() {
          const t = await workspace.require(L10n).translator(ID);
          const sign = { label: t("action.sign", "Place a Signature…"), command: SignPdf.id };
          const redact = { label: t("action.redact", "Black Out…"), command: RedactPdf.id };
          return [
            {
              draws: "boxes",
              label: t("draw.boxes", "Mark areas"),
              runs: [redact, { ...sign, one: true }],
            },
            { draws: "lines", label: t("draw.lines", "Sign by hand"), runs: [sign] },
          ];
        },
      }),
    }),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => toolsHelp }) }),
    // its server part, as the runtime: what it is lent was read as the caller
    adapter<PdfWorkApi, typeof server>(PdfWork, (f) => {
      const runtime = f.asRuntime();
      return { run: (file, job) => runtime.server.run(file, job) };
    }),
    // a job is its caller's
    adapter<ScanJobsApi, typeof server>(ScanJobs, (f) => ({
      start: (title, params) => f.server.start(title, params),
    })),
  ],
});
