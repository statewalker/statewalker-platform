// PROTOTYPE fragment: markdown. Views of markdown resources (outline, html, editor) over the files
// fragment's content, the recently opened notes, and its save command.
// Source of the pattern: do-active-runtime's markdown fragment.

import { defineFragment, provide, setting, settingsGroup } from "@statewalker/core.sdk";
import { FileContent } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import { adapters } from "./adapters.js";
import { ID as MARKDOWN, MARKDOWN_EDITOR, MARKDOWN_NOTE } from "./api.js";
import { commands } from "./commands.js";
import { markdownHelp } from "./help.js";
import { views } from "./views.js";

export default defineFragment({
  id: MARKDOWN,
  title: "Markdown",
  settings: { theme: "plain" },
  requires: [FileContent, L10n],
  client: { source: "client.ts", components: [MARKDOWN_EDITOR, MARKDOWN_NOTE] },
  contributes: [
    ...adapters(),
    ...views(),
    ...commands(),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => markdownHelp }) }),
    settingsGroup({ id: "editor", title: "Editor", icon: "pencil", section: "options", order: 20 }),
    settingsGroup({
      id: "editor.markdown",
      title: "Markdown",
      icon: "book-open",
      section: "options",
    }),
    setting({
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
