// The notes fragment (statewalker-root#831, N1): quick notes kept in the fragment's own instance,
// a notes view, commands for people, agents (MCP) and the JSON API, two settings and its texts
// (English here, other languages in sidecars). statewalker-platform's old apps/notes demo rebuilt
// on the platform; its lifecycle parts follow as the platform gains them (#831's table).

import { defineFragment, provide, setting, settingsGroup, Views } from "@statewalker/core.kernel";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { ID, Notes } from "./api.js";
import { commands, menus } from "./commands.js";
import { type Settings, server } from "./server.js";
import { views } from "./views.js";

const defaults: Settings = { sort: "added", "copy-buttons": true };
const own = setting<Settings>;

const settings = () => [
  settingsGroup({ id: "notes", title: "Notes", order: 20 }),
  own({
    key: "sort",
    group: "notes",
    title: "Sort",
    description: "The order of the notes",
    type: "choice",
    choices: [
      { value: "added", label: "As added" },
      { value: "alphabetical", label: "Alphabetical" },
    ],
  }),
  own({
    key: "copy-buttons",
    was: ["copyButtons"],
    group: "notes",
    title: "Copy buttons",
    description: "A Copy button on each note",
    type: "boolean",
  }),
];

export default defineFragment({
  id: ID,
  version: "1.0.0",
  title: "Notes",
  settings: defaults,
  requires: [L10n, Views, Workbench],
  server,
  // its client half: NoteEditor, and the notes view's tab (client/client.tsx)
  client: { source: "../client/client.tsx", components: ["NoteEditor"] },
  contributes: (f) => [
    provide(Notes, { level: "workspace", create: () => ({ list: () => f.server.list() }) }),
    ...views(f),
    ...commands(f),
    ...menus(),
    ...settings(),
  ],
});
