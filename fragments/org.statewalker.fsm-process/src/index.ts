// PROTOTYPE fragment: the FSM process engine (statewalker-root#783, ADR
// fsm-process-engine-as-fragment), its runtime half. Its instance holds the app runtime's engine
// (statewalker-fsm's, #785: server.ts, engine.ts), the package's `./server` entry, built and loaded
// apart: the host pairs the two halves, and this one never imports it. Its view types are the
// explorer's panels and the debugger's (#786: debugger.ts), opened per principal from the View
// menu and drawn by its React client half on the shadcn kit; its commands give agents and the JSON
// API the engine's acts, granted by the caller's level on the app runtime. In the fragment
// declaration API (ADR fragment-declaration-api, statewalker/statewalker-root#1012, as amended
// #1023): its `Engine` adapter (link.ts) is the only gateway to its server part, every view
// reloads on the typed change `RunsChanged`, and its contributions are data (an array).

import { defineFragment, provide, setting, Views } from "@statewalker/core.sdk";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource, NOTICE_CHOICES, NOTICES_GROUP } from "@statewalker/system.workbench/api";
import {
  DEBUG_COMPONENT,
  DEBUGGER_PANELS,
  EXPLORER_COMPONENTS,
  ID,
  REQUEST_COMPONENT,
  TARGETS_COMPONENT,
} from "./api.js";
import { commands } from "./commands.js";
import { debugView } from "./debug-view.js";
import { debuggerViews } from "./debugger.js";
import { processesHelp } from "./help.js";
import { startJobs } from "./jobs.js";
import { engine, type Settings } from "./link.js";
import { startAgents } from "./model.js";
import { startRequests } from "./requests.js";
import type { server } from "./server.js";
import { views } from "./views.js";

export default defineFragment<typeof server, Settings>({
  id: ID,
  title: "Processes",
  requires: [L10n, Views],
  // the library set its app runtime runs: "apps" (statewalker-fsm's apps' processes and the
  // fragment's own) or "examples" (fsm.process's examples), set by the application; and the
  // adapter its agent states run on: "scripted" (their bundles' stand-ins) or "model" (the
  // application's model provider through the runtime half, agents.ts and model.ts)
  settings: { library: "apps", agents: "scripted", notify: "bell" },
  client: {
    source: "../client/client.tsx",
    components: [
      ...Object.values(EXPLORER_COMPONENTS),
      REQUEST_COMPONENT,
      TARGETS_COMPONENT,
      ...Object.values(DEBUGGER_PANELS).map((p) => p.component),
      DEBUG_COMPONENT,
    ],
  },
  contributes: [
    engine,
    ...views,
    ...debuggerViews,
    debugView,
    ...commands,
    setting({
      key: "notify",
      group: NOTICES_GROUP,
      title: "A process asks you something",
      type: "choice",
      choices: NOTICE_CHOICES,
    }),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => processesHelp }) }),
  ],
  // its runs in the runtime's Jobs views (jobs.ts), where the runtime has a job index; its runs'
  // open requests as their addressees' views, announced by a notification (requests.ts); its
  // agents' steps answered with the application's model provider (model.ts)
  start: (scope, f) => {
    const stops = [startJobs(scope), startRequests(scope), startAgents(scope, f)];
    return () => {
      for (const stop of stops) stop?.();
    };
  },
});
