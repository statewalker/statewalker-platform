// The template application: an application definition as plain data (which fragments, its brand,
// setting defaults). An app runtime is created from it. Copy this folder to start an application:
// change the id, the title, the brand and the fragments.

import type { Application } from "@statewalker/core.kernel";
import { ID as HELLO, ShowHello } from "@statewalker/fragment.hello/api";
import { ID as JOBS, ShowJobs } from "@statewalker/system.jobs/api";
import { ID as L10N } from "@statewalker/system.l10n/api";
import { ID as WORKBENCH } from "@statewalker/system.workbench/api";

export const templateApp: Application = {
  id: "org.statewalker.app.template",
  version: "1.0.0",
  title: "Template",
  // system.jobs: the jobs a greeting later runs, listed, followed and cancelled per member
  fragments: [L10N, WORKBENCH, JOBS, HELLO],
  branding: { title: "Template", accent: "#0f766e" },
  settings: {},
  // its initial layout: the views its page opens, in order (statewalker-platform#340)
  layout: [{ command: ShowHello.id }, { command: ShowJobs.id, zone: "aside" }],
};
