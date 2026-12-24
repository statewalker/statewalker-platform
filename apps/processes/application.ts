// The processes application (statewalker-root#792; one application, decided on #645 Q2; #762
// step 6): statewalker-fsm's process explorer and debugger apps on the platform. The workbench,
// its language, and the FSM process fragment: the process library, the Start form, the runs and
// each run as workbench views opened per member, the engine's acts granted by their level. The
// fragment runs statewalker-fsm's engine in its instance (#785); the debugger's panels come with
// #786.

import type { Application } from "@statewalker/core.sdk";
import { ID as FSM_PROCESS, ShowProcesses, ShowRuns } from "@statewalker/fragment.fsm-process/api";
import { ID as HELP } from "@statewalker/system.help/api";
import { ID as JOBS } from "@statewalker/system.jobs/api";
import { ID as L10N } from "@statewalker/system.l10n/api";
import { ID as WORKBENCH } from "@statewalker/system.workbench/api";

export const processesApp: Application = {
  id: "org.statewalker.app.processes",
  version: "1.0.0",
  title: "Processes",
  // with the Jobs views: a member's runs are their jobs there (statewalker/statewalker-root#885)
  fragments: [L10N, WORKBENCH, HELP, JOBS, FSM_PROCESS],
  branding: { title: "Processes", accent: "#b45309" },
  settings: {},
  // its initial layout: the views its page opens, in order (statewalker-platform#340)
  layout: [{ command: ShowRuns.id }, { command: ShowProcesses.id }],
};

/** fsm.process's example processes as an application (statewalker-root#792): the processes
 * application on the fragment's `examples` library set (Expense, LeaveRequest, TeamPoll, Trip,
 * Summarize, Triage, DocSite and the children they spawn), its agent states played by their
 * scripted stand-ins. */
export const processExamplesApp: Application = {
  id: "org.statewalker.app.process-examples",
  version: "1.0.0",
  title: "Process examples",
  fragments: [L10N, WORKBENCH, HELP, FSM_PROCESS],
  branding: { title: "Process examples", accent: "#b45309" },
  settings: { [`${FSM_PROCESS}/library`]: "examples" },
  // its initial layout: the views its page opens, in order (statewalker-platform#340)
  layout: [{ command: ShowRuns.id }, { command: ShowProcesses.id }],
};
