// The reports fragment (statewalker/statewalker-root#1197): pages the assistant makes from a
// collection of documents by a recipe, each statement resting on exact words of a document. A
// report is a job (workflow.ts), its result a Markdown page of a project, which says what it was
// made of: nothing else is kept of it.

import { adapter, defineFragment, Jobs, provide, Views } from "@statewalker/core.sdk";
import { Products } from "@statewalker/fragment.build/api";
import { Model } from "@statewalker/system.agents/api";
import { ProjectChanges } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import { ID, REPORTS_PANEL, ReportJobs, type ReportJobsApi, ReportsChanged } from "./api.js";
import { commands } from "./commands.js";
import { reportsHelp } from "./help.js";
import { steps } from "./make.js";
import type { server } from "./server.js";
import { views } from "./views.js";

/** How long changes are gathered before the view reads the reports again (ms). */
const GATHER_MS = 500;

export default defineFragment({
  id: ID,
  title: "Reports",
  requires: [L10n, Model, Products, Views],
  steps,
  client: { source: "../client/client.tsx", components: [REPORTS_PANEL] },
  // a report is outdated once a document of its collection changed: the open views ask again
  start: ({ workspace: ws }) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tell = () => {
      timer ??= setTimeout(() => {
        timer = undefined;
        ws.publish(ReportsChanged, {});
      }, GATHER_MS);
    };
    const offs = [
      ws.registry.has(ProjectChanges.id) &&
        ws.requireFor(ProjectChanges, undefined).subscribe(tell),
      ws.registry.has(Jobs.id) &&
        ws.require(Jobs).onChange(({ job }) => {
          if (job.fragment === ID) tell();
        }),
    ];
    return () => {
      clearTimeout(timer);
      for (const off of offs) if (off) off();
    };
  },
  contributes: [
    // a report is its caller's job
    adapter<ReportJobsApi, typeof server>(ReportJobs, (f) => ({
      start: (title, params) => f.server.start(title, params),
      asked: () => f.server.asked(),
      forget: (jobs) => f.server.forget(jobs),
    })),
    ...commands(),
    ...views(),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => reportsHelp }) }),
  ],
});
