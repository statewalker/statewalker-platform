---
"@statewalker/core.sdk": minor
"@statewalker/core.shell.browser": minor
"@statewalker/core.ui.view-shadcn": minor
"@statewalker/system.explorer": minor
"@statewalker/system.files": minor
"@statewalker/system.jobs": patch
"@statewalker/system.l10n": minor
"@statewalker/system.s3": minor
"@statewalker/system.workbench": minor
---

Menus have named groups, in one declared order, with titles and submenus.

- `menuGroup({ menu, id, title, submenu, order })` (`@statewalker/core.sdk`) declares a group of a menu; an item names it in `group` and its place there in `order`. An id is a dotted path: "open.storage" is inside "open". A group no one declares comes after the others.
- The workbench declares the groups of File, Edit and View; the explorer those of its "…" menu and its rows' context menu.
- A menu item in the menu `commands` shows only in the list of every command (Ctrl+P). Refresh and Collapse All moved there from File and View; Settings moved from View to File.
- `L10n.menuGroups` translates the titles (`menuGroups.<menu>.<id>`).
- `PointMenuEntry` has `heading` and `items` (a submenu).
