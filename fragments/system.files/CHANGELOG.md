# @statewalker/system.files

## 0.1.0

### Minor Changes

- bdc3bec: `@statewalker/system.files/code-editor` exports `codeAppearance(language)`: the editor's look (the language's mode, colours, theme and line numbers) for a view that only shows code.
- a392c9d: A toolbox, menus and shortcuts that follow the document worked in. They come with its editor and go with it; Undo and Redo stay in the Edit menu, greyed when there is nothing to undo.
  
  - `InstanceContext.tools(tools)` (`@statewalker/core.sdk/client`): an editor or a viewer gives the page its tools (`EditorTool`). A React component uses `useDocument` and `ToolControls` (`@statewalker/core.shell.browser`).
  - `createCodeEditor`'s `tools` and `more` options (`@statewalker/system.files/code-editor`): Undo, Redo, Find and Save, and an editor's own.
  - A key pressed in a document no longer runs the Edit menu's shortcut for the file selected in the explorer: Delete on a spreadsheet's cell asked to delete the file.
  - Icons `undo-2`, `redo-2`, `bold`, `italic` and `code`.
- c290766: Fragments tell the explorer what they know about files, by providing `FileProgress`, `FileStatus`, `FileFields`, `FilePreview` and `FileActions` of `@statewalker/system.files/api`. The tree and the panels show a badge and a progress bar, File Properties shows everything, and the context menu adds the actions offered on the selection. The commands `system.files/info` and `system.files/actions-for` give the same to a page or an agent, as the caller. `useContextMenu` takes the items to ask for when its menu opens.
- 5506334: `@statewalker/system.files/addresses`: how a link in one file of a project names another (`hrefTo`, `pathOf`, `splitHref`, `addressOf`), and a note's name (`isNote`, `nameOfNote`).
- aae07d5: First release of the platform's packages on npm (statewalker/statewalker-root#952): the core packages (`core.sdk`, `core.host` and its three hosts, `core.shell.browser`, `core.ui.view-shadcn`), the application builder for Node (`devkit.app.node`) and the `system.*` fragments, enough for an application to build and boot from npm.
- c77dda1: Menus have named groups, in one declared order, with titles and submenus.
  
  - `menuGroup({ menu, id, title, submenu, order })` (`@statewalker/core.sdk`) declares a group of a menu; an item names it in `group` and its place there in `order`. An id is a dotted path: "open.storage" is inside "open". A group no one declares comes after the others.
  - The workbench declares the groups of File, Edit and View; the explorer those of its "…" menu and its rows' context menu.
  - A menu item in the menu `commands` shows only in the list of every command (Ctrl+P). Refresh and Collapse All moved there from File and View; Settings moved from View to File.
  - `L10n.menuGroups` translates the titles (`menuGroups.<menu>.<id>`).
  - `PointMenuEntry` has `heading` and `items` (a submenu).
- a8e8031: `neverText` tells by a file's name that it holds no text (a picture, a film, an archive, a program), and the reader of any file as a document no longer opens such files.
- 0ac8fc1: `UNREADABLE` has one more reason, `no-text`: a document whose pages hold no text, such as a scanned PDF. `read-document` refuses it with that reason instead of an empty document.
- e47e504: A panel can follow the file worked in, and a fragment can follow the files a member moves.
  
  - `useWorkedFile()` (`@statewalker/core.shell.browser`): the file whose editor or viewer is the one worked in, as the Outline follows it.
  - `FileMoves` (`@statewalker/system.files/api`): a fragment that provides it on the workspace hears of each rename and move a member's command made, and acts as that member.
- 41c9fb1: A file opens at a place of it: a page, a slide, the rows of a sheet, lines, or a section by its key. A click on a search result goes there.
  
  - `openFile(uri, { place })` (`@statewalker/core.shell.browser`) opens a file at a `DocumentPlace`. The page keeps the place until the document can go there.
  - `InstanceContext.places(go)` (`@statewalker/core.sdk/client`), and `useDocument`'s `goTo`: an editor or a viewer tells how to go to a place.
  - `createCodeEditor`'s `places` option (`@statewalker/system.files/code-editor`) goes to a line, and `headingAt` (`./addresses`) finds a section's heading by its key.
- 78b2326: An Outline panel (View > Outline), on the right, for every editor: the headings, declarations, keys, rules or elements of the document worked in, as it is typed. It marks where the cursor is, and choosing an entry goes there.
  
  - `InstanceContext.outline(outline)` (`@statewalker/core.sdk/client`): an editor or a viewer gives the page its outline (`DocumentOutline`: entries, the active one, `go`). `headingEntries` nests a list of headings.
  - `createCodeEditor`'s `outline` option (`@statewalker/system.files/code-editor`) reads it from the text's syntax: Markdown, JavaScript, TypeScript, JSON, CSS, HTML and XML.
  - An editor opened in a tab behind another now gets its language's colours.
- 3a70700: Each page has its own tabs of files, and each tab its history. A link opens in the tab it is in (`context.open` of a client half's component, `openFile` of the shell), Ctrl+click in a new one; Back and Forward go through what a tab showed; an editor closes with the last tab that shows it. A file opens on the page that asked: a call carries its page (`CommandScope.page`), and `system.files/open` takes `focus: false`. A moved file stays in its tab and its editor.

### Patch Changes

- d051be3: The code editor takes a text from elsewhere with its own line ends: one with Windows line ends no longer adds a blank line of its own.
- 9e99dc2: Editor text is no longer lost silently (statewalker-root#906). `draftText` keeps typing not yet sent over a remote text, sending it at once. When a file changes elsewhere while an editor's typing is unsaved, autosave stops and the text, TypeScript, Markdown and rich-text (Portable Text) editors show a conflict with "Keep mine" and "Take theirs" (`editorConflict()` in `@statewalker/core.sdk/a2ui`).
- 4eb4072: A file panel shows its files as thumbnails: "Thumbnails" in its "…" menu. A client half draws small pictures of the files of a MIME type a browser has no image of with `renderer.thumbnail(mime, draw)`; `pageThumbnails` of `@statewalker/core.shell.browser` finds them.
- Updated dependencies [e22d5d6]
- Updated dependencies [3c1419c]
- Updated dependencies [6f04cf7]
- Updated dependencies [406e42d]
- Updated dependencies [d9eca5b]
- Updated dependencies [9e99dc2]
- Updated dependencies [a392c9d]
- Updated dependencies [c290766]
- Updated dependencies [4eb4072]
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
- Updated dependencies [2046585]
- Updated dependencies [41c9fb1]
- Updated dependencies [78b2326]
- Updated dependencies [0c50753]
- Updated dependencies [e4abce8]
- Updated dependencies [3a70700]
- Updated dependencies [315dd96]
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
  - @statewalker/system.workbench@0.1.0
  - @statewalker/system.l10n@0.1.0
