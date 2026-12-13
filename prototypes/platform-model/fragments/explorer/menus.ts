// The explorer's menu items: the menu bar's File, Edit and View, the explorer's toolbar
// (`explorer/title`) and the context menu of its rows and of the file panels' rows
// (`explorer/context`, `when` the entry is a file, a folder or a project's root). The keys run on
// the selection of the view last used. Source: statewalker-platform apps/files
// fragments/files/fragment.client.jsonc (menus, keybindings).

import { menu } from "../../src/model/fragment.ts";
import {
  CollapseAll,
  ConfigureDefaultEditor,
  Copy,
  CopyPath,
  Cut,
  Delete,
  Duplicate,
  NewFile,
  NewFolder,
  NewPanel,
  OpenFile,
  OpenPanel,
  OpenResource,
  OpenWith,
  Paste,
  Properties,
  Refresh,
  Rename,
  ShowExplorer,
  Unmount,
} from "./api.ts";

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
  menu(OpenFile, { menu: "file", title: "Open File…", group: "2", key: "Alt+O" }),
  menu(NewPanel, { menu: "file", title: "New File Panel", group: "3" }),
  menu(Refresh, { menu: "file", title: "Refresh", group: "8" }),

  menu(Cut, { menu: "edit", title: "Cut", group: "1", key: "Ctrl+X" }),
  menu(Copy, { menu: "edit", title: "Copy", group: "1", key: "Ctrl+C" }),
  menu(Paste, { menu: "edit", title: "Paste", group: "1", key: "Ctrl+V" }),
  menu(Duplicate, { menu: "edit", title: "Duplicate", group: "2", key: "Ctrl+D" }),
  menu(Rename, { menu: "edit", title: "Rename…", group: "2", key: "F2" }),
  menu(Delete, { menu: "edit", title: "Delete", group: "2", key: "Delete" }),
  menu(CopyPath, { menu: "edit", title: "Copy Path", group: "3", key: "Alt+C" }),

  menu(ShowExplorer, { menu: "view", title: "Explorer", group: "1", key: "Alt+E" }),
  menu(Properties, { menu: "view", title: "File Properties", group: "1", key: "Alt+Enter" }),
  menu(CollapseAll, { menu: "view", title: "Collapse All", group: "2" }),

  menu(NewFile, { menu: "explorer/title", title: "New File…", icon: "asset:new-file.svg" }),
  menu(NewFolder, { menu: "explorer/title", title: "New Folder…", icon: "asset:new-folder.svg" }),
  menu(Refresh, { menu: "explorer/title", title: "Refresh", icon: "asset:refresh.svg" }),
  menu(CollapseAll, { menu: "explorer/title", title: "Collapse All", icon: "asset:collapse.svg" }),

  menu(OpenResource, { menu: "explorer/context", title: "Open", group: "1", when: FILE }),
  menu(OpenWith, { menu: "explorer/context", title: "Open With…", group: "1", when: FILE }),
  menu(OpenPanel, {
    menu: "explorer/context",
    title: "Open in File Panel",
    group: "1",
    when: FOLDERS,
  }),
  menu(NewFile, { menu: "explorer/context", title: "New File…", group: "2", when: FOLDERS }),
  menu(NewFolder, { menu: "explorer/context", title: "New Folder…", group: "2", when: FOLDERS }),
  menu(Cut, { menu: "explorer/context", title: "Cut", group: "3", when: ENTRIES, key: "Ctrl+X" }),
  menu(Copy, { menu: "explorer/context", title: "Copy", group: "3", when: ENTRIES, key: "Ctrl+C" }),
  menu(Paste, {
    menu: "explorer/context",
    title: "Paste",
    group: "3",
    when: FOLDERS,
    key: "Ctrl+V",
  }),
  menu(Duplicate, { menu: "explorer/context", title: "Duplicate", group: "3", when: ENTRIES }),
  menu(Rename, {
    menu: "explorer/context",
    title: "Rename…",
    group: "4",
    when: ENTRIES,
    key: "F2",
  }),
  menu(Delete, {
    menu: "explorer/context",
    title: "Delete",
    group: "4",
    when: ENTRIES,
    key: "Delete",
  }),
  menu(CopyPath, { menu: "explorer/context", title: "Copy Path", group: "5", when: ANY }),
  menu(Properties, { menu: "explorer/context", title: "Properties", group: "5", when: ANY }),
  menu(ConfigureDefaultEditor, {
    menu: "explorer/context",
    title: "Configure Default Editor…",
    group: "5",
    when: FILE,
  }),
  menu(Unmount, { menu: "explorer/context", title: "Unmount…", group: "6", when: ["mount"] }),
];
