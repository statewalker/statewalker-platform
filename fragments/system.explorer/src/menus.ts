// The explorer's menu items for the files fragment's commands (its own commands' items are in
// their declarations, commands.ts): the menu bar's File and Edit, the explorer's toolbar
// (`system.explorer/title`: an item with a group is in its "…" menu) and the context menu of its rows and of the file panels' rows
// (`system.explorer/context`, `when` the entry is a file, a folder or a project's root). The keys
// run on the selection of the view last used. A command of another fragment has no declaration
// here to put them in, so they stay `menu(...)` items: `menus()` before the explorer's commands,
// `laterMenus()` after them, which keeps each group's order. Source: statewalker-platform
// apps/files fragments/system.files/fragment.client.jsonc (menus, keybindings).

import { menu } from "@statewalker/core.sdk";
import {
  ConfigureDefaultEditor,
  Copy,
  CopyPath,
  Cut,
  Delete,
  Download,
  Duplicate,
  NewFile,
  NewFolder,
  OpenFile,
  OpenResource,
  OpenWith,
  Paste,
  Rename,
  Unmount,
  Upload,
} from "@statewalker/system.files/api";
import { CONTEXT_MENU, TITLE_MENU } from "./api.js";

const FILE = ["file"];
const FOLDERS = ["directory", "mount"];
const ENTRIES = ["file", "directory"];
const ANY = ["file", "directory", "mount"];

export const menus = () => [
  menu(NewFile, {
    menu: "file",
    title: "New File…",
    group: "1",
    key: "Alt+N",
    icon: "asset:new-file.svg",
  }),
  menu(NewFolder, {
    menu: "file",
    title: "New Folder…",
    group: "1",
    key: "Alt+Shift+N",
    icon: "asset:new-folder.svg",
  }),
  menu(OpenFile, {
    menu: "file",
    title: "Open File…",
    group: "2",
    key: "Alt+O",
    icon: "file-input",
  }),
  menu(Upload, {
    menu: "file",
    title: "Upload Files…",
    group: "2",
    icon: "upload",
    page: "upload",
  }),
  menu(Download, {
    menu: "file",
    title: "Download",
    group: "2",
    icon: "download",
    page: "download",
  }),

  menu(Cut, { menu: "edit", title: "Cut", group: "1", key: "Ctrl+X", icon: "scissors" }),
  menu(Copy, { menu: "edit", title: "Copy", group: "1", key: "Ctrl+C", icon: "copy" }),
  menu(Paste, { menu: "edit", title: "Paste", group: "1", key: "Ctrl+V", icon: "clipboard-paste" }),
  menu(Duplicate, {
    menu: "edit",
    title: "Duplicate",
    group: "2",
    key: "Ctrl+D",
    icon: "copy-plus",
  }),
  menu(Rename, { menu: "edit", title: "Rename…", group: "2", key: "F2", icon: "pencil" }),
  menu(Delete, {
    menu: "edit",
    title: "Delete",
    group: "2",
    key: "Delete",
    icon: "trash-2",
    destructive: true,
  }),
  menu(CopyPath, {
    menu: "edit",
    title: "Copy Path",
    group: "3",
    key: "Alt+C",
    icon: "link",
    page: "copy",
  }),

  menu(NewFile, { menu: TITLE_MENU, title: "New File…", icon: "asset:new-file.svg" }),
  menu(NewFolder, { menu: TITLE_MENU, title: "New Folder…", icon: "asset:new-folder.svg" }),
  menu(Upload, {
    menu: TITLE_MENU,
    title: "Upload Files…",
    group: "1",
    icon: "upload",
    page: "upload",
  }),
  menu(Download, {
    menu: TITLE_MENU,
    title: "Download",
    group: "1",
    icon: "download",
    page: "download",
  }),

  menu(OpenResource, {
    menu: CONTEXT_MENU,
    title: "Open",
    group: "1",
    when: FILE,
    icon: "file-input",
  }),
  menu(OpenWith, {
    menu: CONTEXT_MENU,
    title: "Open With…",
    group: "1",
    when: FILE,
    icon: "file-pen",
  }),
  menu(NewFile, { menu: CONTEXT_MENU, title: "New File…", group: "2", when: FOLDERS }),
  menu(NewFolder, { menu: CONTEXT_MENU, title: "New Folder…", group: "2", when: FOLDERS }),
  menu(Upload, {
    menu: CONTEXT_MENU,
    title: "Upload Files…",
    group: "2",
    when: FOLDERS,
    icon: "upload",
    page: "upload",
  }),
  menu(Download, {
    menu: CONTEXT_MENU,
    title: "Download",
    group: "2",
    when: FILE,
    icon: "download",
    page: "download",
  }),
  menu(Cut, {
    menu: CONTEXT_MENU,
    title: "Cut",
    group: "3",
    when: ENTRIES,
    key: "Ctrl+X",
    icon: "scissors",
  }),
  menu(Copy, {
    menu: CONTEXT_MENU,
    title: "Copy",
    group: "3",
    when: ENTRIES,
    key: "Ctrl+C",
    icon: "copy",
  }),
  menu(Paste, {
    menu: CONTEXT_MENU,
    title: "Paste",
    group: "3",
    when: FOLDERS,
    key: "Ctrl+V",
    icon: "clipboard-paste",
  }),
  menu(Duplicate, {
    menu: CONTEXT_MENU,
    title: "Duplicate",
    group: "3",
    when: ENTRIES,
    icon: "copy-plus",
  }),
  menu(Rename, {
    menu: CONTEXT_MENU,
    title: "Rename…",
    group: "4",
    when: ENTRIES,
    key: "F2",
    icon: "pencil",
  }),
  menu(Delete, {
    menu: CONTEXT_MENU,
    title: "Delete",
    group: "4",
    when: ENTRIES,
    key: "Delete",
    icon: "trash-2",
    destructive: true,
  }),
  menu(CopyPath, {
    menu: CONTEXT_MENU,
    title: "Copy Path",
    group: "5",
    when: ANY,
    icon: "link",
    page: "copy",
  }),
];

/** The context menu's items after the explorer's own (Properties). */
export const laterMenus = () => [
  menu(ConfigureDefaultEditor, {
    menu: CONTEXT_MENU,
    title: "Configure Default Editor…",
    group: "5",
    when: FILE,
  }),
  menu(Unmount, {
    menu: CONTEXT_MENU,
    title: "Unmount…",
    group: "6",
    when: ["mount"],
    icon: "unplug",
  }),
];
