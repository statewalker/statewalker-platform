// The prototype's application (statewalker/statewalker-root#961): the two rewritten fragments,
// hello and notes, beside fragments in today's API (system.*, and notes-export, which reaches the
// rewritten notes through its `Notes` adapter and adds a button to its view).

import type { Application } from "@statewalker/core.kernel";
import { ID as JOBS } from "@statewalker/system.jobs/api";
import { ID as L10N } from "@statewalker/system.l10n/api";
import { ID as WORKBENCH } from "@statewalker/system.workbench/api";
import { ID as HELLO, ShowHello } from "./fragments/org.statewalker.hello/src/api.ts";
import { ID as NOTES, ShowNotes } from "./fragments/org.statewalker.notes/src/api.ts";

export const NOTES_EXPORT = "org.statewalker.notes-export";

export const declarationApp: Application = {
  id: "org.statewalker.app.declaration-api",
  version: "0.0.0",
  title: "Declaration API prototype",
  fragments: [L10N, WORKBENCH, JOBS, HELLO, NOTES, NOTES_EXPORT],
  settings: {},
  layout: [{ command: ShowHello.id }, { command: ShowNotes.id }],
};
