// The summaries fragment (statewalker/statewalker-root#1189): what each file, folder and collection
// is about, written by the owner's fast model from the texts the build fragment's chain read. They are
// made by a job (summaries.ts) and kept by the server part; a step of the chain (step.ts) gives those
// of the files to the search; the command `overview` tells them (overview.ts).

import { adapter, defineFragment, forward, provide, Views } from "@statewalker/core.sdk";
import { AgentPlugin } from "@statewalker/fragment.assistant/api";
import { Products, Step } from "@statewalker/fragment.build/api";
import { Model } from "@statewalker/system.agents/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import { aboutType } from "./about.js";
import { ID, type MakeParams, Overview, Store, type StoreApi, Visible } from "./api.js";
import { commands } from "./commands.js";
import { fileFields } from "./file-info.js";
import { summariesHelp } from "./help.js";
import type { server } from "./server.js";
import { summaryStep } from "./step.js";
import { summariesOf } from "./summaries.js";
import { summariesType } from "./views.js";

const INSTRUCTIONS = `Some projects have summaries of their documents. When you do not know what there is, or a question is about many documents, look at ${Overview.id} first: without \`uri\` for the projects, then with the \`uri\` of a folder or a collection for what it holds. Then search in the folder that fits. A model wrote the summaries, as it did a search result with \`summary\`: they tell where to look. Never answer from them alone and never cite them: read the document, and cite that.`;

export default defineFragment({
  id: ID,
  title: "Summaries",
  requires: [L10n, Model, Products, Views],
  steps: {
    make: (scope, params: MakeParams) => summariesOf(scope.workspace).make(scope, params),
    finish: (scope, _params: MakeParams, why: string | null) =>
      summariesOf(scope.workspace).finish(scope, why),
  },
  contributes: [
    // the runtime's own record: who asks for what is in it is checked before (commands.ts, overview.ts)
    adapter<StoreApi, typeof server>(Store, (f) => {
      const { server } = f.asRuntime();
      return {
        projects: () => server.projects(),
        choose: (project, choice) => server.choose(project, choice),
        get: (keys) => server.get(keys),
        put: (kept) => server.put(kept),
        keep: (keys) => server.keep(keys),
        forgetFailed: () => server.forgetFailed(),
        rev: () => server.rev(),
        bump: () => server.bump(),
        active: () => server.active(),
        start: (title, params) => server.start(title, params),
        ended: (job, why) => server.ended(job, why),
        stopped: () => server.stopped(),
      };
    }),
    adapter(Visible, forward("visible")),
    provide(Step, { level: "workspace", create: summaryStep }),
    ...commands(),
    summariesType,
    aboutType,
    fileFields(),
    provide(AgentPlugin, {
      level: "workspace",
      create: (ws) => ({
        name: "summaries",
        // only where there are some
        instructions: async () =>
          (await summariesOf(ws).projects()).length ? INSTRUCTIONS : undefined,
        tools: [Overview.id],
      }),
    }),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => summariesHelp }) }),
  ],
  start: ({ workspace, runtime }) => summariesOf(workspace).follow(runtime),
});
