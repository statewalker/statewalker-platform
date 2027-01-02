# @statewalker/core.ui.view-shadcn

Formerly `@statewalker/ui.view.shadcn` (renamed by statewalker/statewalker-root#950; versions up to 0.1.5 are on npm under the old name).

## 0.1.0

### Minor Changes

- 431fa2f: An application may arrange its page as an assistant's: `frame: "assistant"` puts a column of names at the start (what one starts with, the views, the lists of the layout's new zone `column`), one conversation in the middle, and what is opened from it beside it. A fragment adds a row to the top of the column with a menu item in `STARTBAR`. A client half says that another view lists its view (`listed`) and draws names alone in the column (`useInColumn`, `useListedInFront`). `branding.greeting` is what the page says before anything was said.
- 4bd9aa4: A fragment's server methods can ask how their caller stands on the host: `ctx.standing()` is `"keeper"`, `"person"` or `"visitor"`, for what all users of a host share. The page's shell has `useSeen` (is an element on the screen?) and `fragmentAddresses` (the address at which a fragment answers the page's requests), and the icons `map` and `map-pin` are new.
- b050ada: Views draw charts: `chart(id, bind("/costs"))` of `@statewalker/core.sdk/a2ui` draws rows as bars, lines, areas or dots, with the same rows as a table.
  
  - `chartData(spec)` gives what a `ChartSpec` draws, or why nothing can be drawn.
  - The page's component is `Chart`, in the colours `--chart-1` to `--chart-8` of `styles.css`. Observable Plot is loaded with the first chart.
  - `@statewalker/system.files/csv` reads a CSV text into rows (`parseCsv`, `decodeText`).
  - `@statewalker/core.ui.view-shadcn` has the icon `chart-column`.
- b4bc121: A chat's view has a Stop button while a turn runs. It stops that chat's turn alone, through the new command `StopSession`: `StopTurn` and the `Agents` adapter's `stop` take an optional `thread`, without which they stop the member's latest turn, as before. The icon `square` joins the kit's.
- e20ed3f: A tool of an editor can have a color as its value (`{ type: "color", is, set }`): a well in the toolbox and at the selection, and a well with a field to type the color in the Properties panel. New icons: `mouse-pointer`, `circle`, `slash`, `type`, `shapes`, `pause`, `step-over`.
- c91ec6a: The workbench knows the project each member works in: that of the file they last brought to the front, or the one they chose since in a view (`WorkbenchApi.projectOf`, `workOn`, and the change `ProjectChosen`). Views of one project follow it, those of a member who only reads too: the page tells its own view which file is in front. The kit has the icon `pin`.
  
  A notification with a `key` takes the place of the earlier one of that key, and `WorkbenchApi.withdraw` takes it back.
- c807eae: A key typed for something else answers no question.
  
  - A dialog with `interrupts` (an agent asks) gives the keys to none of its buttons.
  - Cancel is the last button, and has the keys where the answer can't be undone.
  - A dialog that closes gives the keys back to what had them, and a view opened by a command takes them.
  - The approval of `system.files/write` shows the lines that change.
- 296702b: Icons for moving through pages and changes, zoom and rotation (`chevron-left`, `arrow-down`,
  `zoom-in`, `zoom-out`, `rotate-cw`, `file-diff`, `message-square`, `corner-down-right`,
  `external-link`), and the page's styles for a rich text's code field.
  
  The toolbox puts a view's own controls right after its tools, on as few rows as they need; an
  editor's menus take the second row of a phone's header whole; every editor starts at the same distance under its tab.
- a392c9d: A toolbox, menus and shortcuts that follow the document worked in. They come with its editor and go with it; Undo and Redo stay in the Edit menu, greyed when there is nothing to undo.
  
  - `InstanceContext.tools(tools)` (`@statewalker/core.sdk/client`): an editor or a viewer gives the page its tools (`EditorTool`). A React component uses `useDocument` and `ToolControls` (`@statewalker/core.shell.browser`).
  - `createCodeEditor`'s `tools` and `more` options (`@statewalker/system.files/code-editor`): Undo, Redo, Find and Save, and an editor's own.
  - A key pressed in a document no longer runs the Edit menu's shortcut for the file selected in the explorer: Delete on a spreadsheet's cell asked to delete the file.
  - Icons `undo-2`, `redo-2`, `bold`, `italic` and `code`.
- 0cc333f: The icons `arrow-up-narrow-wide` and `crosshair`.
- aae07d5: First release of the platform's packages on npm (statewalker/statewalker-root#952): the core packages (`core.sdk`, `core.host` and its three hosts, `core.shell.browser`, `core.ui.view-shadcn`), the application builder for Node (`devkit.app.node`) and the `system.*` fragments, enough for an application to build and boot from npm.
- f5c1200: The parts of a panel are drawn without frames, as development environments draw them: `Section` (a title with its actions, its content, a thin line from the part before) in place of cards, and editors that reach their panel's edges. A view asks for that with the class `sw-flush`.
- 7e09c25: Two folders kept the same, on any storages (`@statewalker/fragment.folder-sync`).
  
  - Synchronize With… in a folder's menu pairs it with a folder of any storage. Changes are copied both ways as they are made, and both folders are checked whole every 15 minutes (a setting).
  - A file changed in both folders is left as it is until a person chooses a version. Many files deleted at once wait for a yes.
  - Both folders have an icon in the explorer that opens a box with the other folder's path. A run shows its progress, and the Synchronized Folders view lists every pair.
  - The engine alone, `openSync` of `./engine`, works on any three `FilesApi`.
  - `system.files`: `FileMarks`, a kind of file information for lasting properties of a file (an icon, lines, buttons), answered by `info` as `marks`. The explorer draws them in its rows and in File Properties.
  - `core.ui.view-shadcn`: `Popover`, and the icon `arrow-left-right`.
- e6c6550: Fragment archives have stable file names and a manifest of version 1 (statewalker-root#1138).
  
  - `fragment.json` says what the fragment requires, its commands with their access levels, its permissions, hosts, data version and source commit, and the SHA-256 of each file. Its schema is `@statewalker/core.sdk/fragment.schema.json`. The author's fields are in `package.json`, under `statewalker`.
  - An archive carries the styles of its client half, `client.css`, which the page applies in that fragment's views alone. `@statewalker/core.ui.view-shadcn` exports the Tailwind theme as `./theme.css`.
  - A host provides the core packages and the `/api` of the `system.*` fragments; an archive carries every other fragment's `/api` that it uses.
  - `buildFragmentArchive` has the option `release`, and `checkFragmentRelease` builds a release again and compares. `buildFragmentArchive` returns `FragmentManifest`; `archiveHalf` and `archiveManifest` are replaced by `archiveFile` and `fragmentManifest`.
  - Stores still take and run archives of the earlier form.
- eba26b0: The files panels show what a version control knows of the files (statewalker-platform#806).
  
  - `system.files`: a status may have a `sign` (one to three characters shown instead of its word) and a `tone` (`added`, `modified`, `conflict`, `ignored`), a mark a `text` beside its icon (`ok`: green), and an offered action a `submenu`.
  - `system.files`: `FileBaseline` and the command `system.files/baseline` give a file's base version; `createCodeEditor` takes a `baseline` (`baselineOf`) and marks the added, changed and removed lines, and `rebase()` asks for it again. `./baseline` has what an editor's view type needs for that.
  - `system.explorer`: the names take the tone's colour, and a row shows the sign and the mark's text.
  - `core.shell.browser`: an offered context menu item may be under a submenu. `usePanelTools` gives the page the tools of a panel at the side: the toolbox and the menu bar show them while it is in front, then the document's again.
  - `core.ui.view-shadcn`: icons `git-merge`, `git-commit`, `eye-off`, `plus`, `minus` and `history`.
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
- 9996514: An application's brand may start from a named style: `branding: { title, style: "mono" }`, one of `paper`, `mono`, `ember` and `aurora`, each with its colours for light and dark, its fonts and its shapes. The brand's own accent, tokens, fonts and the new `shape` win over it. The page's bars draw their content in the bars' own colours, so they may be dark beside white documents. The build copies the style's fonts, and the node page server serves `.woff2` with its type. New utilities: `rounded-control`, `rounded-row`, `rounded-message`, `bg-message`.
- e983617: For the rich-text editor's tools in the page's toolbox.
  
  - `Icon` has `code-xml`, `list-checks`, `list-ordered`, `minus`, `strikethrough` and `table`.
  - The page's styles draw a code block without a border, with its language on its corner. The tables' styles moved to the rich-text fragment, whose `styles.css` an application with it imports.
- ba3dac1: Icons for office files: `file-word`, `file-excel`, `file-slides`, and `file-spreadsheet` for CSV. `fileIconName` names them.
- f0bbe19: The fragments of an application follow the same rules.
  
  - `offerUndo(ctx, said, command, args)` of `@statewalker/system.workbench/undo` tells a member what they removed, with a button that brings it back.
  - A fragment tells the search and the list of Ctrl+P about what it keeps that is no file with the adapter `Findable`; `FindThings` asks them all. Ctrl+P finds files too.
  - `missingModel`, `modelMoves` and `noModel` of `@statewalker/system.agents/no-model`, and the page's `MissingNote`, say in one way that no model answers, with the button that mends it. A declared error's data may hold `actions`, which its notification shows as buttons.
  - An action offered on files names the `group` of the menu it stands in: `FileAction.group` is required in TypeScript.
  - A dialog's main button says what it does: Create, Rename, Open as Project.
  - A key pressed right after a click acts on what was clicked.
  - New icons, among them `activity`, `folder-sync`, `gauge`, `package`, `plug` and `rocket`.
  - `serverInstance` of `@statewalker/core.host/testing` keeps the alarm a server part sets (`alarm()`).
- b25ab29: The page has one bar of icons at its start for the views around the documents, one view at a time on each side, and a new place under the documents (`zone: "below"`). What an application's layout opens at the end and below starts closed. The tools of a document are in its own tab, those without room in a "…" menu. A file's tab has its name alone unless two are alike. Close Tab closes the view in front, and the code editor has a context menu (`EditorTool.context`). The page uses the application's accent as its one accent. A job that is done is told in the bell's list alone, unless its setting says else.
- 7443506: The explorer shows one tree of folders, and a storage is mounted, configured and connected again from any folder of it.
  
  - Storages stand in the tree at their mount points, also inside each other's folders. File panels go up to the top of the tree.
  - Every folder has a Mount button that lists the kinds of storage. Every storage has Reconnect and Configure, also where it says why it does not answer.
  - Settings › Files › Mounts lists the storages with the same buttons and forms. The S3 page left the settings, as its form is there.
  - An S3 bucket is a kind of storage (`s3`): `AddConnection` and `EditConnection` ask with the common form.
  - File › Storage › Mount Storage… replaces Mount a Local Folder…, Mount Browser Storage, Add S3 Storage… and Grant Folder Access Again.
  - A menu item's `page` can be `reconnect`: the page asks for access to a picked folder before the command runs.
  - `MountStorage` takes the mount's own `name`, and `ask` to show the form filled with the given values.
  - The page's kit draws the icon `memory-stick`.
- e4abce8: The page's sides fold away with a button and come back as wide as they were, and their tabs show icons. On a phone the views of the sides open in drawers, from a bar at the foot. A file's editor fills its tab. The setting `system.workbench/menu-bar` hides the menu bar behind one button.
- 3a70700: Each page has its own tabs of files, and each tab its history. A link opens in the tab it is in (`context.open` of a client half's component, `openFile` of the shell), Ctrl+click in a new one; Back and Forward go through what a tab showed; an editor closes with the last tab that shows it. A file opens on the page that asked: a call carries its page (`CommandScope.page`), and `system.files/open` takes `focus: false`. A moved file stays in its tab and its editor.
- b60b78b: Perspectives: an installed application brings its own places, and each person chooses between them.
  
  - A place takes views by the tags of the commands that open them (`takes`), and so does a group of the View menu. A view installed later finds its place by itself, and is marked as new.
  - A fragment's `application` may have `places`, a `title` and an `icon`. With two sets of places or more, the page has a switch; `ChoosePerspective` keeps the choice of each member.
  - `VIEW_TAGS`, `STANDARD_PLACES` and `VIEW_GROUPS` (`@statewalker/core.sdk`) are the broad tags, the usual places and the views read as tabs.
  - View has Choose a Perspective… and Reset Layout. Views that no place of the perspective names are under Other Views.
  - New fragments: `org.statewalker.household`, `org.statewalker.research`, `org.statewalker.development`.
- e20ed3f: One Properties panel for all editors (`context.properties`), opened by View > Properties: the values of what is selected in the document worked in, or of the document. An outline may say that its parts are `layers`, and give `hide`, `lock` and `move`: the Outline panel is called Layers then, and its entries have them.
- ea96f00: A Run menu, and editors' tools in the status bar.
  
  - Commands and tools go into the menu `run`; its keys work while a person types in an editor.
  - An `EditorTool` with `menu: "statusbar"` shows in the page's status bar, and a tool's label may have values (`[key, english, params]`).
  - `context.open` (`@statewalker/core.sdk/client`) takes a `place`: another file opens at its line.
  - Icons `smartphone` and `hammer`.
- 5a414ad: The settings show one group at a time, listed with an icon in two parts, Options and Features.
  
  - `settingsGroup` takes an `icon` (a name of the kit's icons) and a `section`: `"options"`, or `"features"` when left out.
  - The kit has shadcn/ui's `Switch`, and the icons `bot`, `git-branch`, `history`, `palette`, `share-2` and `shield-check`.
- 6519ab0: The keys stay in the page when what had them is gone (an item done, a dialog or a help page closed). Find a Command lists views and commands by what they are called in the interface language and by other words for them. Signing in, the vault, a tab's buttons and the close button of a dialog (`nameDialogClose`) are in the person's language, also before the application is there.
- 458e78a: `ToolbarSelect`: a `NativeSelect` among the arrow keys of a `Toolbar`. The left and right arrows go to its neighbours, the up and down arrows through its options.
- 24191dc: `Checkbox`: shadcn/ui's checkbox, for the platform's settings dialog (statewalker/statewalker-root#836).
- 37c79b5: Add `Badge` (shadcn/ui's, with `variant`) and `Icon`, `fileIconName`, `setAssetBase`: icons by name (Lucide, coloured per file type) or a fragment's SVG asset drawn as a mask in the text's colour.
- 0ec70ff: Add `PointMenu` (and `PointMenuEntry`): a menu at a point, for context menus and a menu bar's drop-downs, over `DropdownMenu`: entries with an icon, a key hint, a separator above, or a destructive look; a choice closes it, then runs the entry.
- f7c3e4e: Right-to-left: the components use logical utilities (`ms-`, `ps-`, `inset-s-`, `text-start`, `border-s`, `rounded-s`) and follow the nearest `dir`; `Tree` swaps ArrowLeft and ArrowRight under `dir="rtl"`; `Icon` mirrors the directional icons; new `isRtl(el)`, `inlineKey(key, el)`, and Radix's `DirectionProvider` and `useDirection` for the primitives.
- 40181f0: Upstream shadcn/ui's `Table` (`TableHeader`, `TableBody`, `TableFooter`, `TableRow`, `TableHead`, `TableCell`, `TableCaption`) and `Alert` (`AlertTitle`, `AlertDescription`, `alertVariants`); `Icon` draws `workflow`, `play`, `circle-x` and `octagon-x` (the FSM process explorer, statewalker-root#792).
- 8e4602b: Drop the `./fragment` entry (an `init` that did nothing; nothing imports it) and the unused `@statewalker/shared-registry` dependency. The README follows the platform's template (statewalker/statewalker-root#836).
- 3ffedd4: What people met as they carried out the use cases (`docs/use-cases.md`) in the kitchen sink application.
  
  - Each member has a main explorer and File Properties of their own: `isMainExplorer`, `isExplorerId` and `isProperties` tell their views, whose ids are `explorer` and `properties` for the owner, `explorer:<name>` and `properties:<name>` for another member. `AccessApi.who` answers the caller's user and level.
  - Somebody who only reads opens files and folders, in editors that say so (`InstanceContext.reading`). Once they may write, their page starts again, so that nothing they type is refused.
  - `Workbench.onActive` tells whose page brought a view to the front.
  - The model's key is set in Settings beside the model; `configured` says whether both are there, `needs` which is missing. A setting with `scope: "user"` is offered for its user alone.
  - Deleting several files goes on after one that fails and answers it in `failed`. A fragment that provides `FileDeletes` has the question say which other files go too.
  - Edit's Cut, Copy, Paste and Delete act on the text while one is edited.
  - An application built for a supervised host has its storage backends: `buildRuntimeRelease({ setup })`. S3 says `no-s3` where a host has none.
  - A refused argument is named as it was written, with its slashes.
- 51df3a4: New icon names: `underline`, `strikethrough`, `list-ordered`, `table`, `picture`, `align-left`, `align-center`, `align-right` and `align-justify`.

### Patch Changes

- b889a2d: Settings › Mounts says which storage does not answer and why, and the tree and the file panels say it in the words its kind has for it.
  
  A dialog (`DialogContent`, `AlertDialogContent`) taller than the window stays inside it and scrolls, so its title and its buttons are in reach on a low window or a phone. The buttons of `DialogFooter` keep a gap when they are stacked.
- 2644e21: The page has a dialog to find one thing by typing. Ctrl+P (Cmd+P) lists the commands of the menu bar with their keys (View > Find a Command…), and a client half shows its own list with `openPicker`. A page item (`renderer.pageItems`) takes a `key`, which works while typing too, unless the editor typed in uses it itself. `recentFiles()` answers the files last opened on the page. The kit's `CommandDialog` takes `shouldFilter`.
- 07209f0: `menuPaths()` tells where each entry of the menu bar is, with the submenus an application's places make, so the help says "View › Share › Team" (#1115). Cancel is the last button of the password dialog too, and on a phone the buttons of every dialog are in the same order, the main one first.
- 05f29ce: The icon `mouse-pointer-click`, for choosing something in a page.
- dc68878: A bell in the page's header lists the notifications after their toasts are gone: how many are new, what each said and when, and its buttons while the runtime still holds it. The list is kept in this browser, for 30 days and at most 100. A runtime that started again no longer has its first notifications taken for ones already shown. The kit has the `bell` icon.
- 0c50753: A menu item with `page: "today"` runs its command with the day it is for the person (`date`, as "2026-12-25"), which a runtime cannot know. The icons `tag`, `waypoints` and `calendar-days` are drawn. `OUTLINE_TYPE` (`@statewalker/system.workbench/api`) lets a view open as a tab beside the Outline.
- 4b222ad: `picture` is a well-known view: a file drawn as a picture that any browser shows. `PlacedDocument` gives a document worked in inside another view its own tools and keys. Icons for drawing: `highlighter`, `layers`, `move-up-right`, `pen-tool`.
- 734a0fa: The peer range of `react` and `react-dom` is `^19.0.0`, which these packages need. It said `>=18`, but an install with React 18 failed.
- a4f8e7a: What the agents' review of the kitchen sink found, mended. Undo keeps one's own words while others write in the page; Escape leaves a table's cells, and a closed dialog gives the keys back; a server that runs no scripts says so in the page, the schedule and the deployment; notices of processes say how a run ended (`JobInfo.outcome`) and go once their request is over; members who only read are asked in dialogs too, and tick no tasks; a chart follows its table; a live cell says that it can't ask the network; the view of deployments has the visitors' address to open and copy.
- 1701963: Scripts in a project. `HostApp.publicOnly` runs an application's scenario with the network its hosts give by default, public addresses alone. On Cloudflare, `src/hosts/<fragment id>.ts` gives one fragment's Worker what its server part needs of the host, and the main Worker's WebAssembly is uploaded beside it. A fragment's workerd test can import a WebAssembly module (`*.wasm?module`). A new icon, `square-terminal`.
- 98a342a: The icon `signature` for commands and menus.
- 3b95c06: `Icon` draws four more names: `messages-square`, `send`, `library` and `quote` (the chat and wiki fragments, statewalker-platform#313).
- ef524ae: The icon `cpu`.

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
