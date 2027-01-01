// Documents translated, with their layout kept. The runtime half takes a document apart and writes the
// new one as the person or the agent who asked; the owner's model translates the pieces, and the server
// part keeps them.

import { adapter, defineFragment, provide } from "@statewalker/core.sdk";
import { FileContent } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource, Workbench } from "@statewalker/system.workbench/api";
import { ID } from "./api.js";
import { commands } from "./commands.js";
import { fileActions } from "./file-actions.js";
import { translateHelp } from "./help.js";
import type { server } from "./server.js";
import { steps } from "./steps.js";
import { Kept, type KeptApi, Translations, type TranslationsApi } from "./tokens.js";

export default defineFragment({
  id: ID,
  title: "Translate",
  requires: [FileContent, L10n, Workbench],
  steps,
  contributes: [
    ...commands(),
    fileActions(),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => translateHelp }) }),
    // the runtime's own: whoever asks gives the words that a translation is found by
    adapter<KeptApi, typeof server>(Kept, (f) => {
      const { server } = f.asRuntime();
      return {
        get: (keys) => server.get(keys),
        put: (kept) => server.put(kept),
        keep: (made) => server.keep(made),
        next: (uri, next) => server.next(uri, next),
        made: (uri) => server.made(uri),
        about: (uri) => server.about(uri),
      };
    }),
    // a job is its caller's
    adapter<TranslationsApi, typeof server>(Translations, (f) => ({
      start: (title, params) => f.server.start(title, params),
    })),
  ],
});
