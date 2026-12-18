// PROTOTYPE: the notes application, a template as plain data: which fragments, branding and
// application-level setting defaults. An app runtime is created from it (runtime-cell.ts create).

import type { Application } from "@statewalker/core.kernel";
import { ID as MARKDOWN } from "@statewalker/fragment.markdown/api";
import { ID as NOTES } from "@statewalker/fragment.notes/api";
import { ID as PDF } from "@statewalker/fragment.pdf/api";
import { ID as EXPLORER } from "@statewalker/system.explorer/api";
import { ID as FILES } from "@statewalker/system.files/api";
import { ID as L10N } from "@statewalker/system.l10n/api";
import { ID as WORKBENCH } from "@statewalker/system.workbench/api";

export const notesApp: Application = {
  id: "org.statewalker.app.notes",
  version: "1.0.0",
  title: "Notes",
  fragments: [FILES, L10N, WORKBENCH, MARKDOWN, EXPLORER, PDF, NOTES],
  branding: { title: "Notes", accent: "#2f6fde" },
  settings: { [`${MARKDOWN}/theme`]: "notes-light" },
};
