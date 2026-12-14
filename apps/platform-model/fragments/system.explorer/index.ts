// PROTOTYPE fragment: explorer. The layouts of files: the Explorer (a tree or a list), File
// Properties and file panels as view objects shared by every connection (views.ts), the menus and
// keys that run the files fragment's commands on what is picked there (menus.ts), and its settings
// (in the settings dialog's groups). It provides the files fragment's `FileSelection` (state.ts).
// Uploads and downloads are the files fragment's commands; the page picks the files and saves the
// bytes (the items' `page` actions, web/page-actions.ts).

import {
  defineFragment,
  messages,
  provide,
  setting,
  settingsGroup,
} from "../../src/model/fragment.ts";
import { Settings, Views } from "../../src/model/runtime-api.ts";
import { FileContent, FileSelection, ProjectFiles } from "../system.files/api.ts";
import { L10n } from "../system.l10n/api.ts";
import { Workbench } from "../system.workbench/api.ts";
import { ID as EXPLORER, MOUNTS_VIEW } from "./api.ts";
import { commands } from "./commands.ts";
import { menus } from "./menus.ts";
import { FilesState, MOUNTS_TYPE, State } from "./state.ts";
import { views } from "./views.ts";

const defaults = {
  showHidden: false,
  foldersFirst: true,
};
const own = setting<typeof defaults>;

/** Its settings, in the settings dialog's groups Files › Explorer and Files › Mounts (the group
 * Files is the files fragment's). */
const settings = () => [
  settingsGroup({
    id: "files.explorer",
    title: "Explorer",
    description: "The files tree and panels",
  }),
  settingsGroup({
    id: "files.mounts",
    title: "Mounts",
    description:
      "Each storage's name, and its mount point: the path its files are at (resource://<mount point>/…)",
    order: -1,
    view: { id: MOUNTS_VIEW, type: MOUNTS_TYPE },
  }),
  own({
    key: "showHidden",
    group: "files.explorer",
    title: "Show hidden files",
    description: "Names that start with a dot",
    type: "boolean",
  }),
  own({ key: "foldersFirst", group: "files.explorer", title: "Folders first", type: "boolean" }),
];

export default defineFragment({
  id: EXPLORER,
  version: "1.0.0",
  title: "Files",
  settings: defaults,
  // the toolbar's icons (Lucide's), served beside the page; a sidecar may replace any per language
  assets: ["new-file.svg", "new-folder.svg", "refresh.svg", "collapse.svg"],
  requires: [ProjectFiles, FileContent, Views, Settings, Workbench, L10n],
  contributes: () => [
    provide(State, { level: "workspace", create: (ws) => new FilesState(ws) }),
    // what the files commands act on when they get no `uri`
    provide(FileSelection, { level: "workspace", create: (ws) => ws.require(State) }),
    ...views(),
    ...commands(),
    ...menus(),
    ...settings(),
    // its own texts: English plural forms (the inline text is "other"); the other languages are
    // its sidecars (fragments/explorer.de, .fr, .ru)
    messages("en", { "items.one": "{count} item" }),
  ],
});
