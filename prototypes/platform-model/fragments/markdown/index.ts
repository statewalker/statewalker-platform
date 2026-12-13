// PROTOTYPE fragment: markdown. Views of markdown resources (outline, html, editor) over the files
// fragment's content, the recently opened notes, and its save command.
// Source of the pattern: do-active-runtime's markdown fragment.

import { defineFragment } from "../../src/model/fragment.ts";
import { FileContent } from "../files/api.ts";
import { adapters } from "./adapters.ts";
import { MARKDOWN } from "./api.ts";
import { commands } from "./commands.ts";
import { server, settings } from "./server.ts";
import { views } from "./views.ts";

export default defineFragment({
  id: MARKDOWN,
  version: "1.0.0",
  title: "Markdown",
  settings,
  settingsSchema: {
    theme: {
      title: "Preview theme",
      type: "choice",
      choices: [
        { value: "plain", label: "Plain" },
        { value: "notes-light", label: "Notes (light)" },
      ],
    },
  },
  requires: [FileContent],
  server,
  contributes: (f) => [...adapters(f), ...views(f), ...commands()],
});
