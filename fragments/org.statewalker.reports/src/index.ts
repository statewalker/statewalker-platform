// The reports fragment (statewalker/statewalker-root#1197): pages the assistant makes from a
// collection of documents by a recipe, each statement resting on exact words of a document. A
// report is a job (workflow.ts), its result a Markdown page of a project, which says what it was
// made of: nothing else is kept of it.

import { adapter, defineFragment, provide, Views } from "@statewalker/core.sdk";
import { Products } from "@statewalker/fragment.build/api";
import { Model } from "@statewalker/system.agents/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import { ID, REPORTS_PANEL, ReportJobs, type ReportJobsApi } from "./api.js";
import { commands } from "./commands.js";
import { reportsHelp } from "./help.js";
import { steps } from "./make.js";
import type { server } from "./server.js";
import { views } from "./views.js";

export default defineFragment({
  id: ID,
  title: "Reports",
  requires: [L10n, Model, Products, Views],
  steps,
  client: { source: "../client/client.tsx", components: [REPORTS_PANEL] },
  contributes: [
    // a report is its caller's job
    adapter<ReportJobsApi, typeof server>(ReportJobs, (f) => ({
      start: (title, params) => f.server.start(title, params),
    })),
    ...commands(),
    ...views(),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => reportsHelp }) }),
  ],
});
