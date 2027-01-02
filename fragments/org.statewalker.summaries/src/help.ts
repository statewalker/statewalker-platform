// What the help says of the summaries. English here; the other languages are the sidecar's.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { ABOUT_TYPE, SUMMARIES_TYPE } from "./api.js";

export const summariesHelp: HelpContribution = {
  topics: [
    {
      id: "summaries",
      group: "files",
      title: "Summaries of the files",
      text: `With summaries on, the assistant knows what your documents are about before it searches them, and the search finds a document by what it is about.

An owner turns them on for a project in Settings › Summaries, which first tells how many files have text and how much the model would read. The fast model reads each file once and writes a few sentences; folders and collections get a summary of what they hold. When a file changes, its summary is written again once the files rest for two minutes. An unchanged file costs nothing.

To read them, press What They Are About beside a project there, or run "What the Files Are About" in Find a Command: it lists the folders and files of each project, each with its summary, and a press opens one. The properties of a file say its summary too.

The work is a job you can follow and stop, and it obeys your monthly limit of tokens. A summary is not a source: answers cite the documents, never a summary. Who may not read a file sees no summary that was made from it.

Turning a project off drops its summaries; turning it on again reads its files again.`,
      keywords: ["summary", "summaries", "overview", "about", "tokens", "fast model"],
      views: [SUMMARIES_TYPE, ABOUT_TYPE],
      order: 77,
    },
  ],
};
