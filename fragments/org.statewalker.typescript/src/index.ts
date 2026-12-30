// The TypeScript fragment (statewalker/statewalker-root#860; ADR projects-natures-builders-and-
// history, decision 12: there is no symbol index, the code studio's editor gets symbols from its
// TypeScript language service): TypeScript's language service over a project's files as the
// caller sees them, its commands for people, editors, agents and MCP, and the TypeScript editor.
// TypeScript runs in the server part (src/server.ts, the `./server` entry); this half reads the
// files, narrows them to what the caller sees and sends them there.
// A host gives it TypeScript's libraries (./libs.ts: `./node` on Node, `fetchLibs` in a page).

import { defineFragment, setting, settingsGroup } from "@statewalker/core.sdk";
import { FileContent, ProjectChanges } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID, TYPESCRIPT_EDITOR } from "./api.js";
import { commands } from "./commands.js";
import { typeScriptWork } from "./programs.js";
import { PACKAGE_TYPES } from "./projects.js";
import { views } from "./views.js";

export default defineFragment({
  id: ID,
  title: "TypeScript",
  requires: [FileContent, L10n, ProjectChanges],
  client: { source: "../client/client.ts", components: [TYPESCRIPT_EDITOR] },
  settings: { [PACKAGE_TYPES]: true },
  contributes: [
    typeScriptWork(),
    ...commands(),
    ...views(),
    settingsGroup({ id: ID, title: "TypeScript", icon: "file-code", order: 52 }),
    setting({
      key: PACKAGE_TYPES,
      group: ID,
      title: "Get the types of npm packages",
      description:
        "Takes the types of the packages a project imports, and does not hold, from the npm registry, which learns their names",
      type: "boolean",
    }),
  ],
});
