// PROTOTYPE: the notes application, a template as plain data: which fragments, branding and
// application-level setting defaults. An app runtime is created from it (runtime-cell.ts create).

import type { Application } from "@statewalker/core.sdk";
import { ID as BUILD } from "@statewalker/fragment.build/api";
import { ID as CHARTS } from "@statewalker/fragment.charts/api";
import { ID as MARKDOWN } from "@statewalker/fragment.markdown/api";
import { ID as NOTES, ShowNotes } from "@statewalker/fragment.notes/api";
import { ID as OCR } from "@statewalker/fragment.ocr/api";
import { ID as PDF } from "@statewalker/fragment.pdf/api";
import { ID as PORTABLE_TEXT } from "@statewalker/fragment.portable-text/api";
import { ID as SEARCH } from "@statewalker/fragment.search/api";
import { ID as EXPLORER, ShowExplorer } from "@statewalker/system.explorer/api";
import { ID as FILES } from "@statewalker/system.files/api";
import { ID as HELP } from "@statewalker/system.help/api";
import { ID as JOBS } from "@statewalker/system.jobs/api";
import { ID as L10N } from "@statewalker/system.l10n/api";
import { MENU_BAR_SETTING, ID as WORKBENCH } from "@statewalker/system.workbench/api";

export const notesApp: Application = {
  id: "org.statewalker.app.notes",
  version: "1.0.0",
  title: "Notes",
  // system.jobs: the jobs of its fragments (notes-export's, once installed) for their starters
  // org.statewalker.build: its chain keeps what links to what among the notes, and what the search reads
  fragments: [
    FILES,
    L10N,
    WORKBENCH,
    HELP,
    JOBS,
    MARKDOWN,
    PORTABLE_TEXT,
    BUILD,
    SEARCH,
    EXPLORER,
    PDF,
    // a table of a file as a chart, in a page or an answer
    CHARTS,
    // the text of scanned pages and pictures, for the search
    OCR,
    NOTES,
  ],
  branding: { title: "Notes", accent: "#2f6fde" },
  settings: {
    [MENU_BAR_SETTING]: false,
    [`${MARKDOWN}/theme`]: "notes-light",
    // a note opens as rich text; Open With has its Markdown source
    [`${FILES}/markdown-editor`]: `${PORTABLE_TEXT}/editor`,
  },
  // its initial layout: the views its page opens, in order (statewalker-platform#340)
  layout: [{ command: ShowExplorer.id }, { command: ShowNotes.id }],
};

/** The files alone, on the same server: browsed, edited as Markdown source and searched. The many
 * sessions of scripts/sessions.ts run it beside the notes application. */
export const notesFilesApp: Application = {
  id: "org.statewalker.app.notes-files",
  version: "1.0.0",
  title: "Files of notes",
  fragments: [FILES, L10N, WORKBENCH, HELP, JOBS, MARKDOWN, BUILD, SEARCH, EXPLORER],
  branding: { title: "Files of notes", accent: "#2f6fde" },
  settings: { [MENU_BAR_SETTING]: false },
  layout: [{ command: ShowExplorer.id }],
};
