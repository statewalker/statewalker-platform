// PROTOTYPE fragment: markdown. Views of markdown resources (outline, html, editor) over the files
// fragment's content, the recently opened notes, and its save command.
// Source of the pattern: do-active-runtime's markdown fragment.

import { defineFragment, setting, settingsGroup } from "@statewalker/core.kernel";
import { FileContent } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { adapters } from "./adapters.ts";
import { ID as MARKDOWN, MARKDOWN_EDITOR } from "./api.ts";
import { commands } from "./commands.ts";
import { server, settings } from "./server.ts";
import { views } from "./views.ts";

export default defineFragment({
  id: MARKDOWN,
  version: "1.0.0",
  title: "Markdown",
  settings,
  requires: [FileContent, L10n],
  server,
  client: { source: "client.ts", components: [MARKDOWN_EDITOR] },
  contributes: (f) => [
    ...adapters(f),
    ...views(f),
    ...commands(f),
    settingsGroup({ id: "editor", title: "Editor", order: 20 }),
    settingsGroup({ id: "editor.markdown", title: "Markdown" }),
    setting<typeof settings>({
      key: "theme",
      group: "editor.markdown",
      title: "Preview theme",
      description: "How the HTML view draws a note",
      type: "choice",
      choices: [
        { value: "plain", label: "Plain" },
        { value: "notes-light", label: "Notes (light)" },
      ],
    }),
  ],
});
