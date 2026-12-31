// The jobs core fragment (statewalker/statewalker-root#880; ADR jobs-as-workflows, decision 5), in
// the fragment declaration API (ADR fragment-declaration-api):
// the app runtime's jobs (fragments' Workflows started through `ctx.jobs`, indexed by the runtime
// behind its `Jobs` adapter) for people, agents and MCP: list, follow and cancel, as the caller;
// a Jobs list and a job view per member, drawn by its React client half; the starter notified
// through the workbench when a job ends.

import { defineFragment, Jobs, setting, Views } from "@statewalker/core.sdk";
import { L10n } from "@statewalker/system.l10n/api";
import { NOTICE_CHOICES, NOTICES_GROUP, Workbench } from "@statewalker/system.workbench/api";
import { ID, JOB_PANEL, JOBS_PANEL } from "./api.js";
import { commands } from "./commands.js";
import { fileProgress } from "./files.js";
import { start } from "./start.js";
import { views } from "./views.js";

export default defineFragment({
  id: ID,
  title: "Jobs",
  requires: [L10n, Views, Workbench, Jobs],
  // its client half: the Jobs list's and a job's panels (client/client.tsx)
  client: { source: "../client/client.tsx", components: [JOBS_PANEL, JOB_PANEL] },
  settings: { notify: "toast", "notify-done": "bell" },
  contributes: [
    ...commands(),
    ...views(),
    fileProgress(),
    setting({
      key: "notify",
      group: NOTICES_GROUP,
      title: "A job you started fails or is cancelled",
      type: "choice",
      choices: NOTICE_CHOICES,
    }),
    setting({
      key: "notify-done",
      group: NOTICES_GROUP,
      title: "A job you started is done",
      type: "choice",
      choices: NOTICE_CHOICES,
    }),
  ],
  start,
});
