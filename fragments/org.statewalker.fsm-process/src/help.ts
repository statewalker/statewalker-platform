// What the help says of the processes: starting one, and answering what it asks. English here; the other languages
// are the sidecar's, under `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import {
  AnswerRequest,
  CancelRun,
  DeclineRequest,
  LIBRARY_TYPE,
  REQUEST_TYPE,
  RUN_TYPE,
  RUNS_TYPE,
  ShowProcesses,
  ShowRuns,
  START_TYPE,
  StartRun,
} from "./api.js";

export const processesHelp: HelpContribution = {
  groups: [{ id: "processes", title: "Processes", order: 28 }],
  topics: [
    {
      id: "processes",
      group: "processes",
      order: 10,
      title: "Ask for an approval, or start another process",
      text: `A process is work in steps that several people take part in, such as an approval: one person asks, another answers, and the process goes on by itself, for days if it must.

- **View › Processes** lists those you may start. Choose one, fill in its form and press **Start**. A field for a person offers the members who can answer.
- **View › Runs** lists the ones started, what each waits for and for whom. Open one to read its questions, its answers and its result.
- When a process asks you something, a notification tells you. Its form opens at the right: answer it there, or press **Decline** and say why.
- **Cancel Run**, in the run, ends one that is no longer needed.

A page may be closed meanwhile: the process waits. How it tells you is in **File › Settings… › Notifications**.`,
      keywords: [
        "process",
        "workflow",
        "approval",
        "approve",
        "reject",
        "request",
        "run",
        "form",
        "ask for an approval",
      ],
      views: [LIBRARY_TYPE, START_TYPE, RUNS_TYPE, RUN_TYPE, REQUEST_TYPE],
      commands: [
        ShowProcesses.id,
        ShowRuns.id,
        StartRun.id,
        AnswerRequest.id,
        DeclineRequest.id,
        CancelRun.id,
      ],
    },
  ],
};
