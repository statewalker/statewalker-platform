// PROTOTYPE: the notes application, a template as plain data: which fragments, branding and
// application-level setting defaults. An app runtime is created from it (runtime-cell.ts create).

import type { Application } from "@statewalker/core.kernel";
import { ID as MARKDOWN } from "../fragments/org.statewalker.markdown/api.ts";
import { ID as PDF } from "../fragments/org.statewalker.pdf/api.ts";
import { ID as EXPLORER } from "../fragments/system.explorer/api.ts";
import { ID as FILES } from "../fragments/system.files/api.ts";
import { ID as L10N } from "../fragments/system.l10n/api.ts";
import { ID as WORKBENCH } from "../fragments/system.workbench/api.ts";

export const notesApp: Application = {
  id: "org.statewalker.app.notes",
  version: "1.0.0",
  title: "Notes",
  fragments: [FILES, L10N, WORKBENCH, MARKDOWN, EXPLORER, PDF],
  branding: { title: "Notes", accent: "#2f6fde" },
  settings: { [`${MARKDOWN}/theme`]: "notes-light" },
};
