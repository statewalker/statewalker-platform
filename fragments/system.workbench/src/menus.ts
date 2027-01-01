// The groups of the menu bar's menus, in order. An item of any fragment names one by its id; a
// fragment that needs another declares it with `menuGroup`.

import { type MenuGroup, menuGroup } from "@statewalker/core.sdk";

const groups = (menu: string, list: Omit<MenuGroup, "menu" | "order">[]) =>
  list.map((group, i) => menuGroup({ menu, order: (i + 1) * 10, ...group }));

export const menuGroups = () => [
  ...groups("file", [
    { id: "save" },
    { id: "new", title: "New", submenu: true, icon: "file-plus" },
    { id: "open", title: "Open" },
    { id: "open.storage", title: "Storage", submenu: true, icon: "database" },
    { id: "close" },
    { id: "exchange", title: "Import and export" },
    { id: "settings" },
  ]),
  ...groups("edit", [{ id: "undo" }, { id: "clipboard" }, { id: "find" }, { id: "change" }]),
  ...groups("view", [
    // the document worked in: how it is drawn, where the reader is in it, how large
    { id: "layout" },
    { id: "reading" },
    { id: "pages" },
    { id: "changes" },
    { id: "zoom" },
    { id: "beside" },
    { id: "cells" },
    { id: "folds" },
    { id: "history" },
    { id: "commands" },
    { id: "files", title: "Files", takes: ["files"] },
    { id: "notes", title: "Notes", takes: ["notes"] },
    { id: "assistant", title: "Assistant", takes: ["assistant"] },
    { id: "sharing", title: "Sharing", takes: ["sharing"] },
    { id: "development", title: "Development", takes: ["development"] },
    { id: "activity", title: "Activity", takes: ["activity"] },
    { id: "appearance", title: "Appearance", submenu: true, icon: "palette" },
  ]),
  // the project worked in: its keys act while a file of it is typed in too
  ...groups("run", [{ id: "start" }, { id: "build" }, { id: "debug" }]),
  ...groups("help", [{ id: "help" }]),
];
