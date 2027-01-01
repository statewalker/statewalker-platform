// Recordings to text. The runtime half reads the files and writes the texts as the person or the agent
// who asked; its server part hears them in Workers of its own, which hold nothing but the sound and the
// model, and keeps what was said.

import { adapter, defineFragment, provide } from "@statewalker/core.sdk";
import { answerRange } from "@statewalker/fragment.ocr/ranges";
import { FileContent } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource, Workbench } from "@statewalker/system.workbench/api";
import { ID } from "./api.js";
import { commands, steps } from "./commands.js";
import { fileActions } from "./file-actions.js";
import { transcriptsHelp } from "./help.js";
import type { server } from "./server.js";
import {
  Transcriber,
  type TranscriberApi,
  TranscriptJobs,
  type TranscriptJobsApi,
} from "./tokens.js";

export default defineFragment({
  id: ID,
  title: "Transcripts",
  requires: [FileContent, L10n, Workbench],
  bindings: { loader: true, shipped: true },
  // its server part asks for ranges of the files
  answer: answerRange,
  steps,
  contributes: [
    ...commands(),
    fileActions(),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => transcriptsHelp }) }),
    // its server part, as the runtime: what it is lent was read as the caller
    adapter<TranscriberApi, typeof server>(Transcriber, (f) => {
      const { server } = f.asRuntime();
      return {
        look: (sound) => server.look(sound),
        hear: (sound, file, limits) => server.hear(sound, file, limits),
        text: (sound) => server.text(sound),
      };
    }),
    // a job is its caller's
    adapter<TranscriptJobsApi, typeof server>(TranscriptJobs, (f) => ({
      start: (title, params) => f.server.start(title, params),
    })),
  ],
});
