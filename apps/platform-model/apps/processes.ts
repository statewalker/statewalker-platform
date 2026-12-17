// The processes application (statewalker-root#792; one application, decided on #645 Q2; #762
// step 6): statewalker-fsm's process explorer and debugger apps on the platform. The workbench,
// its language, and the FSM process fragment: the process library, the Start form, the runs and
// each run as workbench views opened per member, the engine's acts granted by their level. The
// fragment runs a stand-in engine until the real one is on npm (#785), and the debugger's panels
// come with #786.

import type { Application } from "@statewalker/core.kernel";
import { ID as FSM_PROCESS } from "@statewalker/fragment.fsm-process/api";
import { ID as L10N } from "@statewalker/system.l10n/api";
import { ID as WORKBENCH } from "@statewalker/system.workbench/api";

export const processesApp: Application = {
  id: "org.statewalker.app.processes",
  version: "1.0.0",
  title: "Processes",
  fragments: [L10N, WORKBENCH, FSM_PROCESS],
  branding: { title: "Processes", accent: "#b45309" },
  settings: {},
};
