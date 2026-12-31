// PROTOTYPE fragment: explorer. The layouts of files: the Explorer (a tree or a list), File
// Properties and file panels as view objects shared by every connection (views.ts), the menus and
// keys that run the files fragment's commands on what is picked there (menus.ts), and its settings
// (in the settings dialog's groups). It provides the files fragment's `FileSelection` (state.ts).
// Uploads and downloads are the files fragment's commands; the page picks the files and saves the
// bytes (the items' `page` actions, core.shell.browser/src/page-actions.ts).

import {
  adapter,
  defineFragment,
  messages,
  provide,
  Settings,
  setting,
  settingsGroup,
  Views,
} from "@statewalker/core.sdk";
import { FileContent, FileSelection, ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource, Workbench } from "@statewalker/system.workbench/api";
import { ID as EXPLORER, MOUNTS_VIEW } from "./api.js";
import { commands } from "./commands.js";
import { explorerHelp } from "./help.js";
import { menuGroups, menus } from "./menus.js";
import { FilesState, MOUNTS_TYPE, State } from "./state.js";
import { views } from "./views.js";

const defaults = {
  "show-hidden": false,
  "folders-first": true,
};
const own = setting<typeof defaults>;

/** Its settings, in the settings dialog's groups Files › Explorer and Files › Mounts (the group
 * Files is the files fragment's). */
const settings = () => [
  settingsGroup({
    id: "files.explorer",
    title: "Explorer",
    icon: "folder-tree",
    description: "The files tree and panels",
  }),
  settingsGroup({
    id: "files.mounts",
    title: "Mounts",
    icon: "hard-drive",
    description:
      "Every storage and the folder of the tree it is in. Mount another, change one or connect it again.",
    order: -1,
    view: { id: MOUNTS_VIEW, type: MOUNTS_TYPE },
  }),
  own({
    key: "show-hidden",
    was: ["showHidden"],
    group: "files.explorer",
    title: "Show hidden files",
    description: "Names that start with a dot",
    type: "boolean",
  }),
  own({
    key: "folders-first",
    was: ["foldersFirst"],
    group: "files.explorer",
    title: "Folders first",
    type: "boolean",
  }),
];

export default defineFragment({
  id: EXPLORER,
  title: "Files",
  settings: defaults,
  // the toolbar's icons (Lucide's), served beside the page; a sidecar may replace any per language
  assets: ["new-file.svg", "new-folder.svg", "refresh.svg", "collapse.svg"],
  // its views' React components and where the page places them (client/client.tsx)
  client: {
    source: "../client/client.tsx",
    components: ["FilesTree", "FilePanel", "FileDetails", "MountsTable"],
  },
  requires: [ProjectFiles, FileContent, Views, Settings, Workbench, L10n],
  contributes: [
    provide(State, { level: "workspace", create: (ws) => new FilesState(ws) }),
    // what the files commands act on when they get no `uri`: the caller's own
    adapter(FileSelection, (f) => f.workspace.require(State).ofCaller(f.caller)),
    ...views(),
    // the files commands' items, then its own commands with theirs: each group keeps its order
    ...menuGroups(),
    ...menus(),
    ...commands(),
    ...settings(),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => explorerHelp }) }),
    // its own texts: English plural forms (the inline text is "other"); the other languages are
    // its sidecars (fragments/explorer.de, .fr, .ru)
    messages("en", { "items.one": "{count} item" }),
  ],
});
