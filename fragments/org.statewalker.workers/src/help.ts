// What the help says of it. English here; the other languages are the sidecar's, under `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { EraseData, SetVariable, ShowWorker, WORKER_TYPE } from "./api.js";

export const workersHelp: HelpContribution = {
  groups: [{ id: "applications", title: "Applications", order: 26 }],
  topics: [
    {
      id: "worker",
      group: "applications",
      order: 10,
      title: "A web app with a server",
      text: `A project whose \`wrangler.json\` names a module in \`main\` has a **Worker**: code of yours that answers requests, with Durable Objects that keep data. It runs here, behind the preview.

- **File › New › New Project…** makes one that works, from **Web app with a server**.
- **Run › Run Project** opens the page in the Preview. What the project has no file for, the Worker answers.
- Save a file and the Worker starts again with the new code. Its data stays.
- **View › Worker** shows its log, its errors, and its Durable Objects. An error of a run is also in Problems, at its line.
- **Set a Variable…** gives it a value or a secret, which it reads in \`env\`. A secret is in the owner's vault.
- **Erase the Data…** empties its Durable Objects for good.

It answers a whole request at once: no WebSocket, at most 25 MB and 60 seconds. When the application runs in a browser tab, the Worker runs while that tab is open.`,
      keywords: [
        "server",
        "backend",
        "api",
        "worker",
        "durable object",
        "wrangler",
        "variable",
        "secret",
        "log",
      ],
      views: [WORKER_TYPE],
      commands: [ShowWorker.id, SetVariable.id, EraseData.id],
    },
  ],
};
