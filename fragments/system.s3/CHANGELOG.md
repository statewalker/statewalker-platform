# @statewalker/system.s3

## 0.1.0

### Minor Changes

- aae07d5: First release of the platform's packages on npm (statewalker/statewalker-root#952): the core packages (`core.sdk`, `core.host` and its three hosts, `core.shell.browser`, `core.ui.view-shadcn`), the application builder for Node (`devkit.app.node`) and the `system.*` fragments, enough for an application to build and boot from npm.
- c77dda1: Menus have named groups, in one declared order, with titles and submenus.
  
  - `menuGroup({ menu, id, title, submenu, order })` (`@statewalker/core.sdk`) declares a group of a menu; an item names it in `group` and its place there in `order`. An id is a dotted path: "open.storage" is inside "open". A group no one declares comes after the others.
  - The workbench declares the groups of File, Edit and View; the explorer those of its "…" menu and its rows' context menu.
  - A menu item in the menu `commands` shows only in the list of every command (Ctrl+P). Refresh and Collapse All moved there from File and View; Settings moved from View to File.
  - `L10n.menuGroups` translates the titles (`menuGroups.<menu>.<id>`).
  - `PointMenuEntry` has `heading` and `items` (a submenu).
- ee315e2: A storage that does not answer says why in plain words, with what to change, in its notifications and on the S3 Storages page; what S3 said is shown beneath it there.

### Patch Changes

- Updated dependencies [e22d5d6]
- Updated dependencies [3c1419c]
- Updated dependencies [6f04cf7]
- Updated dependencies [406e42d]
- Updated dependencies [bdc3bec]
- Updated dependencies [d9eca5b]
- Updated dependencies [d051be3]
- Updated dependencies [9e99dc2]
- Updated dependencies [a392c9d]
- Updated dependencies [c290766]
- Updated dependencies [4eb4072]
- Updated dependencies [5506334]
- Updated dependencies [2644e21]
- Updated dependencies [aae07d5]
- Updated dependencies [c9df45d]
- Updated dependencies [6b517ba]
- Updated dependencies [a21c2b1]
- Updated dependencies [2d3f975]
- Updated dependencies [b5dad27]
- Updated dependencies [297444f]
- Updated dependencies [70cf1f6]
- Updated dependencies [c77dda1]
- Updated dependencies [3a23980]
- Updated dependencies [020efa4]
- Updated dependencies [a8e8031]
- Updated dependencies [0ac8fc1]
- Updated dependencies [e47e504]
- Updated dependencies [2046585]
- Updated dependencies [41c9fb1]
- Updated dependencies [78b2326]
- Updated dependencies [0c50753]
- Updated dependencies [e4abce8]
- Updated dependencies [3a70700]
- Updated dependencies [315dd96]
- Updated dependencies [734a0fa]
- Updated dependencies [6342ebe]
- Updated dependencies [36505e5]
- Updated dependencies [56dd0c8]
- Updated dependencies [6af4e94]
- Updated dependencies [447ada6]
- Updated dependencies [5df17aa]
- Updated dependencies [5a414ad]
- Updated dependencies [f53d52a]
- Updated dependencies [4e42a10]
- Updated dependencies [0322780]
- Updated dependencies [ded7ce3]
- Updated dependencies [297444f]
- Updated dependencies [e76cd4f]
- Updated dependencies [06b3ece]
- Updated dependencies [447d8b1]
- Updated dependencies [6b199ad]
- Updated dependencies [89a7782]
- Updated dependencies [6b9901d]
- Updated dependencies [ff959f3]
- Updated dependencies [7f1f769]
  - @statewalker/core.sdk@0.1.0
  - @statewalker/system.files@0.1.0
  - @statewalker/system.workbench@0.1.0
  - @statewalker/system.explorer@0.1.0
  - @statewalker/system.l10n@0.1.0
