# @statewalker/core.ui.view-shadcn

Formerly `@statewalker/ui.view.shadcn` (renamed by statewalker/statewalker-root#950; versions up to 0.1.5 are on npm under the old name).

## 0.1.0

### Minor Changes

- b4bc121: A chat's view has a Stop button while a turn runs. It stops that chat's turn alone, through the new command `StopSession`: `StopTurn` and the `Agents` adapter's `stop` take an optional `thread`, without which they stop the member's latest turn, as before. The icon `square` joins the kit's.
- a392c9d: A toolbox, menus and shortcuts that follow the document worked in. They come with its editor and go with it; Undo and Redo stay in the Edit menu, greyed when there is nothing to undo.
  
  - `InstanceContext.tools(tools)` (`@statewalker/core.sdk/client`): an editor or a viewer gives the page its tools (`EditorTool`). A React component uses `useDocument` and `ToolControls` (`@statewalker/core.shell.browser`).
  - `createCodeEditor`'s `tools` and `more` options (`@statewalker/system.files/code-editor`): Undo, Redo, Find and Save, and an editor's own.
  - A key pressed in a document no longer runs the Edit menu's shortcut for the file selected in the explorer: Delete on a spreadsheet's cell asked to delete the file.
  - Icons `undo-2`, `redo-2`, `bold`, `italic` and `code`.
- 0cc333f: The icons `arrow-up-narrow-wide` and `crosshair`.
- aae07d5: First release of the platform's packages on npm (statewalker/statewalker-root#952): the core packages (`core.sdk`, `core.host` and its three hosts, `core.shell.browser`, `core.ui.view-shadcn`), the application builder for Node (`devkit.app.node`) and the `system.*` fragments, enough for an application to build and boot from npm.
- 6b517ba: Fragments contribute help.
  
  - `HelpSource` (`@statewalker/system.workbench/api`): any number of fragments provide it on the workspace, each giving pages, groups of the contents and terms with synonyms, translated by the fragment's own messages under `help.*`. An application shows them with the `system.help` fragment.
  - The menu bar's Help menu has a declared group, `help`.
  - A menu item's `page: "view"` passes the id of the view in front to its command, and its key works while typing.
  - The explorer contributes its pages. The icon `circle-help` is new.
  - A floating window that shows no file no longer takes the toolbox, the document's menus and the Outline from the document beside it.
- 70cf1f6: `Members` (`runtime/members`): the app runtime's access list for fragments, read by its members, changed by an admin's own token as the runtime's `share` is, and heard when it changes or a member's page connects or leaves. Taking access back (`share` with null, `revoke`) now also ends the view connections it had let in, as it did the events connections. The kit has the icon `users`.
  
  A changed role reaches the pages that member already has open: their connection ends and the page connects again under the new level. A page whose token has only expired is no longer closed when someone else is removed.
- c77dda1: Menus have named groups, in one declared order, with titles and submenus.
  
  - `menuGroup({ menu, id, title, submenu, order })` (`@statewalker/core.sdk`) declares a group of a menu; an item names it in `group` and its place there in `order`. An id is a dotted path: "open.storage" is inside "open". A group no one declares comes after the others.
  - The workbench declares the groups of File, Edit and View; the explorer those of its "…" menu and its rows' context menu.
  - A menu item in the menu `commands` shows only in the list of every command (Ctrl+P). Refresh and Collapse All moved there from File and View; Settings moved from View to File.
  - `L10n.menuGroups` translates the titles (`menuGroups.<menu>.<id>`).
  - `PointMenuEntry` has `heading` and `items` (a submenu).
- e983617: For the rich-text editor's tools in the page's toolbox.
  
  - `Icon` has `code-xml`, `list-checks`, `list-ordered`, `minus`, `strikethrough` and `table`.
  - The page's styles draw a code block without a border, with its language on its corner. The tables' styles moved to the rich-text fragment, whose `styles.css` an application with it imports.
- ba3dac1: Icons for office files: `file-word`, `file-excel`, `file-slides`, and `file-spreadsheet` for CSV. `fileIconName` names them.
- e4abce8: The page's sides fold away with a button and come back as wide as they were, and their tabs show icons. On a phone the views of the sides open in drawers, from a bar at the foot. A file's editor fills its tab. The setting `system.workbench/menu-bar` hides the menu bar behind one button.
- 3a70700: Each page has its own tabs of files, and each tab its history. A link opens in the tab it is in (`context.open` of a client half's component, `openFile` of the shell), Ctrl+click in a new one; Back and Forward go through what a tab showed; an editor closes with the last tab that shows it. A file opens on the page that asked: a call carries its page (`CommandScope.page`), and `system.files/open` takes `focus: false`. A moved file stays in its tab and its editor.
- 5a414ad: The settings show one group at a time, listed with an icon in two parts, Options and Features.
  
  - `settingsGroup` takes an `icon` (a name of the kit's icons) and a `section`: `"options"`, or `"features"` when left out.
  - The kit has shadcn/ui's `Switch`, and the icons `bot`, `git-branch`, `history`, `palette`, `share-2` and `shield-check`.
- 24191dc: `Checkbox`: shadcn/ui's checkbox, for the platform's settings dialog (statewalker/statewalker-root#836).
- 37c79b5: Add `Badge` (shadcn/ui's, with `variant`) and `Icon`, `fileIconName`, `setAssetBase`: icons by name (Lucide, coloured per file type) or a fragment's SVG asset drawn as a mask in the text's colour.
- 0ec70ff: Add `PointMenu` (and `PointMenuEntry`): a menu at a point, for context menus and a menu bar's drop-downs, over `DropdownMenu`: entries with an icon, a key hint, a separator above, or a destructive look; a choice closes it, then runs the entry.
- f7c3e4e: Right-to-left: the components use logical utilities (`ms-`, `ps-`, `inset-s-`, `text-start`, `border-s`, `rounded-s`) and follow the nearest `dir`; `Tree` swaps ArrowLeft and ArrowRight under `dir="rtl"`; `Icon` mirrors the directional icons; new `isRtl(el)`, `inlineKey(key, el)`, and Radix's `DirectionProvider` and `useDirection` for the primitives.
- 40181f0: Upstream shadcn/ui's `Table` (`TableHeader`, `TableBody`, `TableFooter`, `TableRow`, `TableHead`, `TableCell`, `TableCaption`) and `Alert` (`AlertTitle`, `AlertDescription`, `alertVariants`); `Icon` draws `workflow`, `play`, `circle-x` and `octagon-x` (the FSM process explorer, statewalker-root#792).
- 8e4602b: Drop the `./fragment` entry (an `init` that did nothing; nothing imports it) and the unused `@statewalker/shared-registry` dependency. The README follows the platform's template (statewalker/statewalker-root#836).
- 51df3a4: New icon names: `underline`, `strikethrough`, `list-ordered`, `table`, `picture`, `align-left`, `align-center`, `align-right` and `align-justify`.

### Patch Changes

- 2644e21: The page has a dialog to find one thing by typing. Ctrl+P (Cmd+P) lists the commands of the menu bar with their keys (View > Find a Command…), and a client half shows its own list with `openPicker`. A page item (`renderer.pageItems`) takes a `key`, which works while typing too, unless the editor typed in uses it itself. `recentFiles()` answers the files last opened on the page. The kit's `CommandDialog` takes `shouldFilter`.
- dc68878: A bell in the page's header lists the notifications after their toasts are gone: how many are new, what each said and when, and its buttons while the runtime still holds it. The list is kept in this browser, for 30 days and at most 100. A runtime that started again no longer has its first notifications taken for ones already shown. The kit has the `bell` icon.
- 0c50753: A menu item with `page: "today"` runs its command with the day it is for the person (`date`, as "2026-12-25"), which a runtime cannot know. The icons `tag`, `waypoints` and `calendar-days` are drawn. `OUTLINE_TYPE` (`@statewalker/system.workbench/api`) lets a view open as a tab beside the Outline.
- 734a0fa: The peer range of `react` and `react-dom` is `^19.0.0`, which these packages need. It said `>=18`, but an install with React 18 failed.
- 3b95c06: `Icon` draws four more names: `messages-square`, `send`, `library` and `quote` (the chat and wiki fragments, statewalker-platform#313).

## 0.1.5

### Patch Changes

- 4b18761: Add the workbench chrome's primitives: Menubar, DropdownMenu, ContextMenu (Radix), Command and CommandDialog (cmdk), and Sonner's `Toaster` coloured by the shadcn tokens, with `toast`.

## 0.1.4

### Patch Changes

- Release of the changes since the last published version:
  
  - files changed: README.md

## 0.1.1

### Patch Changes

- Initial public release from the statewalker multi-repo ecosystem.
