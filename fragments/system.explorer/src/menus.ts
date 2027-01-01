// The explorer's menu items for the files fragment's commands (its own commands' items are in
// their declarations, commands.ts): the menu bar's File and Edit, the explorer's toolbar
// (`system.explorer/title`: an item with a group is in its "…" menu) and the context menu of its rows and of the file panels' rows
// (`system.explorer/context`, `when` the entry is a file, a folder or a project's root), and the
// groups of both, in one order. The keys run on the selection of the view last used. A command of
// another fragment has no declaration here to put them in, so they stay `menu(...)` items. Source: statewalker-platform
// apps/files fragments/system.files/fragment.client.jsonc (menus, keybindings).

import { menu, menuGroup } from "@statewalker/core.sdk";
import {
  ConfigureDefaultEditor,
  ConfigureMount,
  Copy,
  CopyPath,
  Cut,
  Delete,
  DeleteForGood,
  Download,
  Duplicate,
  type FileActionGroup,
  MountStorage,
  NewFile,
  NewFolder,
  OpenResource,
  OpenWith,
  Paste,
  Reconnect,
  Rename,
  Unmount,
  Upload,
} from "@statewalker/system.files/api";
import { CONTEXT_MENU, TITLE_MENU } from "./api.js";

const FILE = ["file"];
const FOLDERS = ["directory", "mount"];
const ENTRIES = ["file", "directory"];
const ANY = ["file", "directory", "mount"];

/** The groups of the explorer's "…" menu and of its rows' context menu, by their order: every group
 * an action of another fragment may name is one of them. */
const GROUPS: Record<FileActionGroup | "refresh", number> = {
  open: 10,
  new: 20,
  clipboard: 30,
  change: 40,
  transfer: 50,
  // (the storages to mount, below, at 55)
  versions: 60,
  project: 70,
  about: 80,
  refresh: 90,
};

/** The kinds of storage to mount in a folder, one item each (views.ts `menusOf`). */
export const STORAGE_GROUP = "storage";

export const menuGroups = () => [
  ...[CONTEXT_MENU, TITLE_MENU].flatMap((menu) =>
    Object.entries(GROUPS).map(([id, order]) => menuGroup({ menu, id, order })),
  ),
  menuGroup({
    menu: CONTEXT_MENU,
    id: STORAGE_GROUP,
    title: "Mount Storage",
    submenu: true,
    icon: "hard-drive",
    order: 55,
  }),
];

export const menus = () => [
  menu(NewFile, {
    menu: "file",
    title: "New File…",
    group: "new",
    key: "Alt+N",
    icon: "asset:new-file.svg",
  }),
  menu(NewFolder, {
    menu: "file",
    title: "New Folder…",
    group: "new",
    key: "Alt+Shift+N",
    icon: "asset:new-folder.svg",
  }),
  menu(Upload, {
    menu: "file",
    title: "Upload Files…",
    group: "exchange",
    icon: "upload",
    page: "upload",
  }),
  menu(Download, {
    menu: "file",
    title: "Download",
    group: "exchange",
    icon: "download",
    page: "download",
  }),

  menu(MountStorage, {
    menu: "file",
    title: "Mount Storage…",
    group: "open.storage",
    icon: "hard-drive",
  }),

  menu(Cut, { menu: "edit", title: "Cut", group: "clipboard", key: "Ctrl+X", icon: "scissors" }),
  menu(Copy, { menu: "edit", title: "Copy", group: "clipboard", key: "Ctrl+C", icon: "copy" }),
  menu(Paste, {
    menu: "edit",
    title: "Paste",
    group: "clipboard",
    key: "Ctrl+V",
    icon: "clipboard-paste",
  }),
  menu(Duplicate, {
    menu: "edit",
    title: "Duplicate",
    group: "change",
    key: "Ctrl+D",
    icon: "copy-plus",
  }),
  menu(Rename, { menu: "edit", title: "Rename…", group: "change", key: "F2", icon: "pencil" }),
  menu(Delete, {
    menu: "edit",
    title: "Delete",
    group: "change",
    key: "Delete",
    icon: "trash-2",
    destructive: true,
  }),
  menu(DeleteForGood, {
    menu: "edit",
    title: "Delete for Good…",
    group: "change",
    key: "Shift+Delete",
    destructive: true,
  }),
  menu(CopyPath, {
    menu: "edit",
    title: "Copy Path",
    group: "clipboard",
    key: "Alt+C",
    icon: "link",
    page: "copy",
  }),

  menu(NewFile, { menu: TITLE_MENU, title: "New File…", icon: "asset:new-file.svg" }),
  menu(NewFolder, { menu: TITLE_MENU, title: "New Folder…", icon: "asset:new-folder.svg" }),
  menu(Upload, {
    menu: TITLE_MENU,
    title: "Upload Files…",
    group: "transfer",
    icon: "upload",
    page: "upload",
  }),
  menu(Download, {
    menu: TITLE_MENU,
    title: "Download",
    group: "transfer",
    icon: "download",
    page: "download",
  }),

  menu(OpenResource, {
    menu: CONTEXT_MENU,
    title: "Open",
    group: "open",
    when: FILE,
    icon: "file-input",
  }),
  menu(OpenWith, {
    menu: CONTEXT_MENU,
    title: "Open With…",
    group: "open",
    when: FILE,
    icon: "file-pen",
  }),
  menu(NewFile, { menu: CONTEXT_MENU, title: "New File…", group: "new", when: FOLDERS }),
  menu(NewFolder, { menu: CONTEXT_MENU, title: "New Folder…", group: "new", when: FOLDERS }),
  menu(Upload, {
    menu: CONTEXT_MENU,
    title: "Upload Files…",
    group: "transfer",
    when: FOLDERS,
    icon: "upload",
    page: "upload",
  }),
  menu(Download, {
    menu: CONTEXT_MENU,
    title: "Download",
    group: "transfer",
    when: FILE,
    icon: "download",
    page: "download",
  }),
  menu(Cut, {
    menu: CONTEXT_MENU,
    title: "Cut",
    group: "clipboard",
    when: ENTRIES,
    key: "Ctrl+X",
    icon: "scissors",
  }),
  menu(Copy, {
    menu: CONTEXT_MENU,
    title: "Copy",
    group: "clipboard",
    when: ENTRIES,
    key: "Ctrl+C",
    icon: "copy",
  }),
  menu(Paste, {
    menu: CONTEXT_MENU,
    title: "Paste",
    group: "clipboard",
    when: FOLDERS,
    key: "Ctrl+V",
    icon: "clipboard-paste",
  }),
  menu(Duplicate, {
    menu: CONTEXT_MENU,
    title: "Duplicate",
    group: "change",
    when: ENTRIES,
    icon: "copy-plus",
  }),
  menu(Rename, {
    menu: CONTEXT_MENU,
    title: "Rename…",
    group: "change",
    when: ENTRIES,
    key: "F2",
    icon: "pencil",
  }),
  menu(Delete, {
    menu: CONTEXT_MENU,
    title: "Delete",
    group: "change",
    when: ENTRIES,
    key: "Delete",
    icon: "trash-2",
    destructive: true,
  }),
  menu(CopyPath, {
    menu: CONTEXT_MENU,
    title: "Copy Path",
    group: "clipboard",
    when: ANY,
    icon: "link",
    page: "copy",
  }),
  menu(ConfigureDefaultEditor, {
    menu: CONTEXT_MENU,
    title: "Configure Default Editor…",
    group: "about",
    when: FILE,
  }),
  menu(Reconnect, {
    menu: CONTEXT_MENU,
    title: "Reconnect",
    group: "project",
    when: ["mount"],
    icon: "refresh-cw",
    page: "reconnect",
  }),
  menu(ConfigureMount, {
    menu: CONTEXT_MENU,
    title: "Configure Storage…",
    group: "project",
    when: ["mount"],
    icon: "settings",
  }),
  menu(Unmount, {
    menu: CONTEXT_MENU,
    title: "Unmount…",
    group: "project",
    when: ["mount"],
    icon: "unplug",
  }),
];
