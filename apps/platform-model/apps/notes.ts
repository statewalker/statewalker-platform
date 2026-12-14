// PROTOTYPE: the notes application, a template as plain data: which fragments, branding and
// application-level setting defaults. An app runtime is created from it (runtime-cell.ts create).

import { EXPLORER } from "../fragments/explorer/api.ts";
import { FILES } from "../fragments/files/api.ts";
import { L10N } from "../fragments/l10n/api.ts";
import { MARKDOWN } from "../fragments/markdown/api.ts";
import { PDF } from "../fragments/pdf/api.ts";
import { WORKBENCH } from "../fragments/workbench/api.ts";
import type { Application } from "../src/model/catalog.ts";

export const notesApp: Application = {
  id: "org.example.notes-app",
  version: "1.0.0",
  title: "Notes",
  fragments: [FILES, L10N, WORKBENCH, MARKDOWN, EXPLORER, PDF],
  branding: { title: "Notes", accent: "#2f6fde" },
  settings: { [`${MARKDOWN}/theme`]: "notes-light" },
};
