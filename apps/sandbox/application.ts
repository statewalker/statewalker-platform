// The sandbox application (statewalker/statewalker-root#848, part of #763): statewalker-platform's
// old apps/sandbox rebuilt on the platform. A script runs in an iframe on a random origin with a
// CellB runtime of its own and reaches the runtime only through the sandbox fragment's broker, under
// the page's token narrowed to the grant; the notes fragment's commands are what a sandbox may be
// granted (apps/sandbox's notebook), and the files fragment holds the folder it may be given.

import type { Application } from "@statewalker/core.sdk";
import { ID as NOTES, NOTES_FOLDER_SETTING } from "@statewalker/fragment.notes/api";
import { ID as SANDBOX, ShowSandbox } from "@statewalker/fragment.sandbox/api";
import { ID as FILES } from "@statewalker/system.files/api";
import { ID as HELP } from "@statewalker/system.help/api";
import { ID as L10N } from "@statewalker/system.l10n/api";
import { ID as WORKBENCH } from "@statewalker/system.workbench/api";

export const sandboxApp: Application = {
  id: "org.statewalker.app.sandbox",
  version: "1.0.0",
  title: "Sandbox",
  fragments: [FILES, L10N, WORKBENCH, HELP, NOTES, SANDBOX],
  branding: { title: "Sandbox", accent: "#0f766e" },
  // the quick notes in the folder its examples grant: a script lists only the files it may read
  settings: { [NOTES_FOLDER_SETTING]: "demo" },
  // its initial layout: the views its page opens, in order (statewalker-platform#340)
  layout: [{ command: ShowSandbox.id }],
};
