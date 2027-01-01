// What the help says of beginning with a sentence. English here; the other languages are the
// sidecar's, under `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { ShowStart, START_TYPE } from "./api.js";

export const startHelp: HelpContribution = {
  topics: [
    {
      id: "sentence",
      group: "start",
      order: 5,
      title: "Make an application from a sentence",
      text: `Say what you want in a sentence, and the assistant begins with an application that already runs.

- With no project yet, the page asks **What do you want to make?** Later, **File › New › Start From a Sentence…** asks it again.
- Press Enter. A project is made from a template and named after your sentence, its page opens in the preview, and a chat opens with your sentence as its first message.
- The assistant changes the page while you look at it. It asks before it writes, and **Undo** under its answer puts the files back.
- **Starts from** chooses another template: a dashboard, a report, a small API.

The assistant needs a model. Where none is chosen the page says so; **New Project…** makes a project without it.`,
      keywords: ["create", "app", "idea", "begin", "start", "assistant", "template", "project"],
      views: [START_TYPE],
      commands: [ShowStart.id],
    },
  ],
};
