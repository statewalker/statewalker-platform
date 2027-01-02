# @statewalker/core.shell.browser

## 0.1.0

### Minor Changes

- 6f04cf7: The core packages' names and boundaries before the first publish (statewalker/statewalker-root#952, ADR package-names-and-boundaries; after #948). `core.sdk` is what fragments are written against: it was `core.kernel`, and now also holds access (`./access`, `./access/tokens`, `./access/peer`) and the registry of files backends (`./files`). `core.host` is what every host shares: it was `core.app-runtime`, with the one HTTP entry as `./edge`. `core.shell.browser` is the page: `core.page.browser` (now `./connection` and `./vault`) and `core.workbench.view-shadcn` in one package. None of the old names was published.
- f9644c8: Each application has an ID and a name. The host lists those a person may open (`GET /applications`), the page writes the ID into its address (`#app=<id>`) and opens from it, and a menu beside the brand switches between them, makes another and renames one.
- 431fa2f: An application may arrange its page as an assistant's: `frame: "assistant"` puts a column of names at the start (what one starts with, the views, the lists of the layout's new zone `column`), one conversation in the middle, and what is opened from it beside it. A fragment adds a row to the top of the column with a menu item in `STARTBAR`. A client half says that another view lists its view (`listed`) and draws names alone in the column (`useInColumn`, `useListedInFront`). `branding.greeting` is what the page says before anything was said.
- 4bd9aa4: A fragment's server methods can ask how their caller stands on the host: `ctx.standing()` is `"keeper"`, `"person"` or `"visitor"`, for what all users of a host share. The page's shell has `useSeen` (is an element on the screen?) and `fragmentAddresses` (the address at which a fragment answers the page's requests), and the icons `map` and `map-pin` are new.
- 3a3acfd: The settings dialog draws a group, "Data kept in this browser": it shows how much the page's address keeps in the browser, what clearing it would cost, and lets the person protect it from automatic clearing and save a copy of the files.
- 62d7171: A text shows views: a `view` block of a Markdown text names a command and its arguments, and `![Plan](plan.pdf)` names a file. What they give is drawn in the text's place for it.
  
  - A slot may name its own call (`ViewSlot.call`), which `ViewsApi.fill` runs as the member whose page draws it. The page names the slot alone, never what is run. Only commands with `access: "read"` that declare `embed` run.
  - A command declared `embed: "at-once"` runs as the text is drawn; one declared `embed: "once-asked"` waits until the reader chooses *Show*.
  - `system.files/show-file` shows a file to read: with the view a fragment provides for it (`Inline`, a new well-known view, "inline"), else its viewer, else its name.
  - The calls of a text are found on the runtime by `@statewalker/system.files/embedded-calls` (`slotsIn`), on the page by `@statewalker/system.files/embeds` (`callIn`, `fileIn`, `slotOf`).
  - A client half draws a slot in an element of its own with `InstanceContext.embed`; a React component with the shell's `Embed`.
- b050ada: Views draw charts: `chart(id, bind("/costs"))` of `@statewalker/core.sdk/a2ui` draws rows as bars, lines, areas or dots, with the same rows as a table.
  
  - `chartData(spec)` gives what a `ChartSpec` draws, or why nothing can be drawn.
  - The page's component is `Chart`, in the colours `--chart-1` to `--chart-8` of `styles.css`. Observable Plot is loaded with the first chart.
  - `@statewalker/system.files/csv` reads a CSV text into rows (`parseCsv`, `decodeText`).
  - `@statewalker/core.ui.view-shadcn` has the icon `chart-column`.
- 93d0245: A view at the page's end or below can be closed: its tab has a cross (on the tab in front, on another one under the pointer), and a button after the tabs hides all of its side.
- e20ed3f: A tool of an editor can have a color as its value (`{ type: "color", is, set }`): a well in the toolbox and at the selection, and a well with a field to type the color in the Properties panel. New icons: `mouse-pointer`, `circle`, `slash`, `type`, `shapes`, `pause`, `step-over`.
- f9644c8: The menu of a person's applications deletes one (to restore it later, or for good) and lets a member leave. `removeRuntime({ forGood: true })` deletes at once, `leaveRuntime` ends the caller's own access, and pages that show a deleted application are told.
- c807eae: A key typed for something else answers no question.
  
  - A dialog with `interrupts` (an agent asks) gives the keys to none of its buttons.
  - Cancel is the last button, and has the keys where the answer can't be undone.
  - A dialog that closes gives the keys back to what had them, and a view opened by a command takes them.
  - The approval of `system.files/write` shows the lines that change.
- c9b8dbc: Files and folders dragged from the computer onto the explorer or a file panel are uploaded there, and dragging a selected row takes the whole selection.
  
  - `core.shell.browser`: `useDrop` takes files of the computer with `onFiles`; `droppedFiles` reads a drop with its folders. A page refuses such files where no view takes them, so the browser no longer opens one in its place.
  - `system.files`: `Upload` takes files in folders (`photos/a.jpg`), empty `folders` and `onClash`. Uploading onto a name that is taken now asks whether to replace it, keep both or skip it, where it was written over before; without a page and without `onClash` it is refused (`unavailable`). `PlaceFiles` settles the names of files before they are sent.
  - A file whose name holds `#`, `?` or `%` opens, copies and moves under its whole name: `list`, the tree and the file commands give its address escaped.
- 88afe55: `EditDocument` and `NewDocument` change and make files that are no text, for people, agents and MCP. The fragment that knows a format gives a `DocumentEditor` for it, on a file's bytes.
  
  A fragment tells what a call of its command would change with a `CallPreview`, and the approval of an agent's call shows it: a dialog may have `changes`, lines before and after.
- a392c9d: A toolbox, menus and shortcuts that follow the document worked in. They come with its editor and go with it; Undo and Redo stay in the Edit menu, greyed when there is nothing to undo.
  
  - `InstanceContext.tools(tools)` (`@statewalker/core.sdk/client`): an editor or a viewer gives the page its tools (`EditorTool`). A React component uses `useDocument` and `ToolControls` (`@statewalker/core.shell.browser`).
  - `createCodeEditor`'s `tools` and `more` options (`@statewalker/system.files/code-editor`): Undo, Redo, Find and Save, and an editor's own.
  - A key pressed in a document no longer runs the Edit menu's shortcut for the file selected in the explorer: Delete on a spreadsheet's cell asked to delete the file.
  - Icons `undo-2`, `redo-2`, `bold`, `italic` and `code`.
- bf939c8: A slot whose view is not shown says why on its element (`data-closed`), so that the fragment that put the slot there can show something of its own instead.
- fb0c1e0: A server may let people in without an invite (`AUTH_OPEN`): whoever opens its page presses Start, the browser makes a key, and the host gives it a name. Until a keeper trusts such a visitor in Settings > People, no code that people write or choose runs for them on the host. A fragment that loads only the code it ships declares `bindings: { loader: "own" }`, which runs for everybody
  
  Folders of the server's own machine open in applications of its keepers only. Anybody else's that were mounted before no longer open: make that person a keeper, or mount the folder in an application of a keeper and share it. On a server with `STATEWALKER_SCRIPTS=off`, tests, Astro sites and fragments of projects no longer run or build either, as scripts already did not.
- 27db73a: A command that fails says why.
  
  - `core.sdk`: `StorageError` is a storage's refusal in words for the person; the runtime's code `storage-refused` carries it. The adapter `FailedCommands` has the commands a member ran that failed lately, which the Problems view lists.
  - `core.host`: an unexpected error (`internal`) names its command and a reference to the log, and tells a person who administers the runtime its first line, without paths, credentials and keys.
  - `core.host.browser`: `DirectoryFiles` says so when the browser forbids a write in a `.git` of a picked folder; its `mkdir` made nothing and told nothing.
- c290766: Fragments tell the explorer what they know about files, by providing `FileProgress`, `FileStatus`, `FileFields`, `FilePreview` and `FileActions` of `@statewalker/system.files/api`. The tree and the panels show a badge and a progress bar, File Properties shows everything, and the context menu adds the actions offered on the selection. The commands `system.files/info` and `system.files/actions-for` give the same to a page or an agent, as the caller. `useContextMenu` takes the items to ask for when its menu opens.
- 4eb4072: A file panel shows its files as thumbnails: "Thumbnails" in its "…" menu. A client half draws small pictures of the files of a MIME type a browser has no image of with `renderer.thumbnail(mime, draw)`; `pageThumbnails` of `@statewalker/core.shell.browser` finds them.
- fabaffa: Files as a person meets them. A name that can't be used is asked again with its reason, and is selected without its extension (`DialogInput.select`). Delete says in plain words what goes, with the number of files in a folder. `copy-to`, `move-to` and `paste` ask once about the names a folder has already, go on after a failure and answer `failed` beside `done`; a file is replaced only by one that is there whole, and none of those moved replaces another one. A file that is no text says so, with Download, instead of opening in the text editor.
- 63f03d8: A fragment shows something in a slot of other fragments' views: `filling(Command, { slot, args })`, as it adds an item to another's menu.
  
  - `args` gives the command's arguments for one view, from its params, or `undefined` for nothing there. It is asked each time the view loads.
  - Each filling is a slot of its own, so the rules of a text's calls hold: only commands with `access: "read"` that declare `embed` run, as the member who reads, and never inside themselves.
  - `BELOW_FILE` (`@statewalker/system.files/api`) is the slot under a file in its editor. An editor of your own offers it with `slots: { [BELOW_FILE]: { many: true } }` and `slot("below", BELOW_FILE)`.
  - A command shown in a text may declare `embedIn`, the name of its argument that takes the address of the file the text is in where the text leaves it out.
- 2644e21: The page has a dialog to find one thing by typing. Ctrl+P (Cmd+P) lists the commands of the menu bar with their keys (View > Find a Command…), and a client half shows its own list with `openPicker`. A page item (`renderer.pageItems`) takes a `key`, which works while typing too, unless the editor typed in uses it itself. `recentFiles()` answers the files last opened on the page. The kit's `CommandDialog` takes `shouldFilter`.
- aae07d5: First release of the platform's packages on npm (statewalker/statewalker-root#952): the core packages (`core.sdk`, `core.host` and its three hosts, `core.shell.browser`, `core.ui.view-shadcn`), the application builder for Node (`devkit.app.node`) and the `system.*` fragments, enough for an application to build and boot from npm.
- f29a7e5: A new server is set up on its page: its first visitor takes a name and a passkey and becomes its keeper (`AUTH_SETUP`, which `init` writes). Keepers see the people of the server in Settings > People, invite them, give a new link to somebody who lost their key, and block. `invite --keeper` names a keeper on a server that has people
- 4ccd747: A document marks what a search found in it. A `DocumentPlace` may have `found`: the pattern, and the text shown around the match. `core.sdk/client` has what an editor needs to mark it without changing its document (`FoundMarks`, `foundIn`, `foundInParts`, `nearestFound`, `untilMovedOn`, `movedOn`), and the page the two colours. A file opened from a view beside the files keeps the editor chosen in its tab.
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
- 3a39de4: A page draws the views of fragments installed at run time, without having been built with them.
  
  - `appBuilder` has the option `installedClients`, off by default. With it, `buildWeb` writes the modules the page shares with installed client halves, and the page runs them for the runtime's owner. They run with the owner's session: see "Views of installed fragments" in `docs/reference/run-time-loading.md` before you turn it on.
  - `clientModules()` and `attach()` give an installed archive's client half as `archives/<id>/<hash>.js`, with its `hash`. The new public method `clientHalf(id, hash)` gives its code. `clientModules()` returns a promise inside a runtime.
  - An archive's client half bundles its libraries, except those in `PAGE_SPECIFIERS`. Build archives with a client half again.
  - A client half that does not run no longer stops the page: its views say why.
  - In a browser tab, the page can connect to a supervised runtime.
- ea96f00: When an application's layout puts several views in one place, the first is in front and the others are tabs behind it, and the columns keep the widths they asked for. `EXPLORER_TYPE` is in `@statewalker/system.explorer/api`, for layouts that put a view beside the explorer.
- 297444f: A person can use several devices, each with its own key. Settings > You lists them, removes one, and links another with a QR code and six digits compared on both.
- c77dda1: Menus have named groups, in one declared order, with titles and submenus.
  
  - `menuGroup({ menu, id, title, submenu, order })` (`@statewalker/core.sdk`) declares a group of a menu; an item names it in `group` and its place there in `order`. An id is a dotted path: "open.storage" is inside "open". A group no one declares comes after the others.
  - The workbench declares the groups of File, Edit and View; the explorer those of its "…" menu and its rows' context menu.
  - A menu item in the menu `commands` shows only in the list of every command (Ctrl+P). Refresh and Collapse All moved there from File and View; Settings moved from View to File.
  - `L10n.menuGroups` translates the titles (`menuGroups.<menu>.<id>`).
  - `PointMenuEntry` has `heading` and `items` (a submenu).
- a895ff7: The menus leave out what the person may not run (statewalker-platform#651): the menu bar, Ctrl+P, the keys, the status and activity bars, and the explorer's toolbar and context menus. `Registry.menus()` gives each item the `access` its command asks for, a member's own workbench view carries their `level`, and `levelCovers` (core.sdk/access) compares the two. Somebody who only reads can now run the reading commands from the menus, which refused every action of theirs. A client half that draws menu items uses `useAllowed` and `runCommand` (core.shell.browser).
- 3568a7d: Any kind of storage is mounted in any folder, configured and connected again by the same commands.
  
  - `StorageTypes` (`@statewalker/system.files/api`): a fragment describes a kind of storage once, with the parameters its form asks for and the storage spec they make. Passwords go to the person's vault; the kind only gets their `vault:` references.
  - New commands `ListStorageTypes`, `MountStorage`, `ConfigureMount` and `Reconnect`. The first two forms open as a dialog unless values are given.
  - New files backend `memory`, on every host: files kept while the instance that holds them is awake.
  - `RuntimeApi.updateMount` also changes a mount's storage (`files`).
  - `ServerContext.reopen(spec)` opens a storage anew. `REOPEN_STORAGE` does so for one a page holds.
  - A dialog's inputs can be a choice (`select`) or a folder of the computer (`folder`), with a help line, and can be `required`. A form asked again says what was wrong (`problem`).
  - Unmounting a storage forgets its secrets in the vault.
- 44428c1: An application that runs in a browser tab moves to a server while it runs: File > Move to… stops it in the tab and opens it on the server, with its files, its search and its jobs half done. It goes on there when the browser is closed. The server's keeper says who may bring applications (`AUTH_ARRIVALS` in `settings.env`), and nobody may until then.
- 3a23980: Each tab has a menu that moves its view without dragging: to the left, the centre or the right, into a floating window, or back to where it would open by itself. It opens by its button, a right click or the keyboard, and the choice is remembered per view type in this browser.
- d330079: A dialog can ask for a text of several lines.
  
  - An input of a command's dialog takes `type: "multiline"`, drawn as a text area.
  - The description of `read-document` names e-books, which `org.statewalker.web-pages` reads.
- 020efa4: A member can leave a workspace from View > Team, and Settings > You says who this browser signs in as and signs it out.
  
  - `Members.leave` (`@statewalker/core.sdk`): a member gives up their own access. Refused to the owner, to an agent, and to somebody who is here through a team.
  - Signing out deletes this browser's key, the only one that opens the name: it asks first.
  - A page whose person has no access any more says so, and offers their own workspace. Before, it said that the server was not answering, and kept trying.
  - The local server (`pnpm serve`) closes a page's connections when the runtime ends them, as the deployed host does.
- 9996514: An application's brand may start from a named style: `branding: { title, style: "mono" }`, one of `paper`, `mono`, `ember` and `aurora`, each with its colours for light and dark, its fonts and its shapes. The brand's own accent, tokens, fonts and the new `shape` win over it. The page's bars draw their content in the bars' own colours, so they may be dark beside white documents. The build copies the style's fonts, and the node page server serves `.woff2` with its type. New utilities: `rounded-control`, `rounded-row`, `rounded-message`, `bg-message`.
- 8917071: The files panels show the names first, the rest as there is place for it (statewalker-platform#806).
  
  - `system.explorer`: sizes, dates, types and marks appear as the names leave place for them. File Info (`FileInfo`, in the context menu, in place of Properties) shows everything about a file over the files. File Properties stays in the View menu.
  - `system.files`: a status or a mark may be a `detail`: told where all there is to know of a file is, not in a list's row.
  - `core.sdk`, `core.host`: the change `SettingChanged`, published when a setting is set, for what keeps something made with it.
  - `core.shell.browser`: `useContextMenu` takes a third argument, to do an item in the page.
- 54c136f: A platform in the browser tab needs no login, and a deployment has no development sign-in.
  
  - The tab's worker signs its own page in (`POST /auth/local`, answered by `serveBrowserHost` and never by the application's Worker). It no longer sets `AUTH_DEV`.
  - `buildWorkerd()` and `buildCloudflare()` leave `POST /auth/dev-login` out of the Worker, so `AUTH_DEV` opens nothing there. `{ devLogin: true }` keeps it: `runOnHost` and `serve` build with it. A deployment that relied on `AUTH_DEV` gets invite links instead (`statewalker-invite`).
- e47e504: A panel can follow the file worked in, and a fragment can follow the files a member moves.
  
  - `useWorkedFile()` (`@statewalker/core.shell.browser`): the file whose editor or viewer is the one worked in, as the Outline follows it.
  - `FileMoves` (`@statewalker/system.files/api`): a fragment that provides it on the workspace hears of each rename and move a member's command made, and acts as that member.
- e983617: For the rich-text editor's tools in the page's toolbox.
  
  - `Icon` has `code-xml`, `list-checks`, `list-ordered`, `minus`, `strikethrough` and `table`.
  - The page's styles draw a code block without a border, with its language on its corner. The tables' styles moved to the rich-text fragment, whose `styles.css` an application with it imports.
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
- 41c9fb1: A file opens at a place of it: a page, a slide, the rows of a sheet, lines, or a section by its key. A click on a search result goes there.
  
  - `openFile(uri, { place })` (`@statewalker/core.shell.browser`) opens a file at a `DocumentPlace`. The page keeps the place until the document can go there.
  - `InstanceContext.places(go)` (`@statewalker/core.sdk/client`), and `useDocument`'s `goTo`: an editor or a viewer tells how to go to a place.
  - `createCodeEditor`'s `places` option (`@statewalker/system.files/code-editor`) goes to a line, and `headingAt` (`./addresses`) finds a section's heading by its key.
- 47bf645: When a person opens a file, the Outline comes forward beside it with the document's structure. It stays away once they close it or fold its side, until they show it again; it covers no panel in use and never the document. Beside the titles it has a section of page thumbnails for PDF files, Word documents and presentations: an editor or a viewer gives them as `pages` of `DocumentOutline` (`@statewalker/core.sdk/client`), and each is drawn when it comes in sight. The strip of thumbnails in the slides' viewer is off until its button is pressed.
- 78b2326: An Outline panel (View > Outline), on the right, for every editor: the headings, declarations, keys, rules or elements of the document worked in, as it is typed. It marks where the cursor is, and choosing an entry goes there.
  
  - `InstanceContext.outline(outline)` (`@statewalker/core.sdk/client`): an editor or a viewer gives the page its outline (`DocumentOutline`: entries, the active one, `go`). `headingEntries` nests a list of headings.
  - `createCodeEditor`'s `outline` option (`@statewalker/system.files/code-editor`) reads it from the text's syntax: Markdown, JavaScript, TypeScript, JSON, CSS, HTML and XML.
  - An editor opened in a tab behind another now gets its language's colours.
- 431fa2f: The theme can follow the system's (`system.workbench/theme`: `light`, `dark` or `system`), and it is each person's own: theirs goes before the workspace's. The owner's choice is in their profile, on every workspace of theirs; any other member's is kept in the workspace, and nobody else sees it. Who only reads may switch the theme too. With `branding.personal: { styles, accent }` an application lets a person choose a named style and an accent colour in the settings (Appearance), for every device of theirs. An accent that would make text unreadable is drawn darker or lighter, and the settings say so. The views shown inside the settings no longer stay as tabs once the settings close. A workspace setting that holds something of each member (`OF_MEMBERS`: its key starts with `members.`) is left out of a runtime's export.
- 4a4eee4: A person's own perspective.
  
  - A view goes to another place, or out of it, in its menu (Places) or with Arrange Views in Places… It is kept for that person, over what the application says, so an update of the application doesn't undo it. Reset Layout puts the views back.
  - Save as a Perspective… keeps the places under a name. Its maker may share it with the workspace, and delete it.
  - An agent may propose one: `ListPerspectives` tells the views there are, `SavePerspective` asks the person first.
  - View has the submenu Perspective for all of it.
  - `viewCommands`, `placesIn` and `placeViews` (`@statewalker/core.sdk`) are how the views of places are found.
  - `describe()` always gives `perspectives`, also the one of an application without places.
- 0c50753: A menu item with `page: "today"` runs its command with the day it is for the person (`date`, as "2026-12-25"), which a runtime cannot know. The icons `tag`, `waypoints` and `calendar-days` are drawn. `OUTLINE_TYPE` (`@statewalker/system.workbench/api`) lets a view open as a tab beside the Outline.
- 44428c1: An application that runs in a browser tab opens without a network: its page and code are kept in the browser, a new version is used once no other page of it is open, and the person is told when the browser may clear what it keeps.
- 586f4df: A page shows its application's name and a turning ring from its first bytes, in its own HTML (`[data-opening]` in `web/index.html`, apps/template has it), until the application is drawn, and says when it takes long or could not be loaded. The fragments' client halves are loaded at once instead of one after the other, and the page server lets the browser keep the build: chunks for good, any other file while it is the same.
- e4abce8: The page's sides fold away with a button and come back as wide as they were, and their tabs show icons. On a phone the views of the sides open in drawers, from a bar at the foot. A file's editor fills its tab. The setting `system.workbench/menu-bar` hides the menu bar behind one button.
- 3a70700: Each page has its own tabs of files, and each tab its history. A link opens in the tab it is in (`context.open` of a client half's component, `openFile` of the shell), Ctrl+click in a new one; Back and Forward go through what a tab showed; an editor closes with the last tab that shows it. A file opens on the page that asked: a call carries its page (`CommandScope.page`), and `system.files/open` takes `focus: false`. A moved file stays in its tab and its editor.
- e20ed3f: Tools of the hand (`EditorTool.inHand`) stand in a strip at the edge of the document, on a phone in a bar at its foot. A person can pull a group of tools out of the toolbox or the strip: it floats over the document, moved by pointer or arrow keys, until it is put back; its place is kept per kind of document. On a phone the Outline and the Properties panel come from below, and leave the document in sight.
- f6bfffb: Whoever takes an invite is offered a passkey on the same page, and the sign-in page says what to do to a person who has one, to somebody new, and to the one who runs the application
- b60b78b: Perspectives: an installed application brings its own places, and each person chooses between them.
  
  - A place takes views by the tags of the commands that open them (`takes`), and so does a group of the View menu. A view installed later finds its place by itself, and is marked as new.
  - A fragment's `application` may have `places`, a `title` and an `icon`. With two sets of places or more, the page has a switch; `ChoosePerspective` keeps the choice of each member.
  - `VIEW_TAGS`, `STANDARD_PLACES` and `VIEW_GROUPS` (`@statewalker/core.sdk`) are the broad tags, the usual places and the views read as tabs.
  - View has Choose a Perspective… and Reset Layout. Views that no place of the perspective names are under Other Views.
  - New fragments: `org.statewalker.household`, `org.statewalker.research`, `org.statewalker.development`.
- 4b222ad: `picture` is a well-known view: a file drawn as a picture that any browser shows. `PlacedDocument` gives a document worked in inside another view its own tools and keys. Icons for drawing: `highlighter`, `layers`, `move-up-right`, `pen-tool`.
- f0bbe19: An application groups its views in places.
  
  - `Application.places` names them, each with a title, an icon and the commands of its views; `describe()` tells them. The page shows one at a time: the open files stay, and each place comes back as it was left. Without `places` nothing changes.
  - Views that belong together (`tabs`) share one button and open as tabs.
  - S3 Storages, Fragments and Model Usage are pages of the settings, which Ctrl+P finds too; Two File Panes is in the File menu.
- e20ed3f: One Properties panel for all editors (`context.properties`), opened by View > Properties: the values of what is selected in the document worked in, or of the document. An outline may say that its parts are `layers`, and give `hide`, `lock` and `move`: the Outline panel is called Layers then, and its entries have them.
- db53c49: A link to a file opens it at the section after its `#`: a heading, a page of a PDF, a slide, a sheet (`offers.pdf#page-3`). `openFile(uri, { place: { section } })` looks its place up; `system.files/open` takes a `section` and answers its `place`; `sectionIn(href)` of `./addresses` reads it from a link.
- 2974a32: What a command answers can be shown in a view, not only the views commands open.
  
  - `resultView(Command, { components, load })` contributes how a command's answer is drawn. A command run with a target that opens no view shows its answer there, with that view or, without one, as a plain table.
  - `ViewsApi.show({ command, args, result, caller }, target)` shows an answer kept from before without running the command again. It is new and optional.
  - An answer over 256 KiB is not drawn: a line says so.
  - The shell exports `Slot` and `useInSlot`, for a client component that places a view's slots itself.
  - `AgentEvent.tool` says which tool's call or answer an event is (its id, or the approval it waited on, and its name), beside the text.
- ea96f00: A Run menu, and editors' tools in the status bar.
  
  - Commands and tools go into the menu `run`; its keys work while a person types in an editor.
  - An `EditorTool` with `menu: "statusbar"` shows in the page's status bar, and a tool's label may have values (`[key, english, params]`).
  - `context.open` (`@statewalker/core.sdk/client`) takes a `place`: another file opens at its line.
  - Icons `smartphone` and `hammer`.
- d0271e4: Passkeys, and keys that are harder to lose.
  
  - A person adds a passkey in Settings > You and signs in with it on a new browser, without an invite or another device. The browser gets a key of its own, which the passkey vouches for once (`/auth/passkeys/add`, `/remove`, `/open`; `@statewalker/core.sdk/access/passkey`).
  - The page asks the browser to keep its data once it holds a person's key, and says once when that browser is the only way into the name.
  - **Changed:** an invite made with `--recover` (`issueInvite` with `recover`) keeps what others shared with the person. To give a name to somebody else, who gets nothing shared with the person before, use the new `--reassign` (`reassign`).
  - **Changed:** a key is the person of one name only, also once it is lost: `POST /auth/enroll` answers 422 for another name, and the page then makes a new key. Of two names that had the same key already, the first to sign in keeps it. The other needs a recovery link. For a name made before, the rule holds from its next sign-in: if its person has lost their browser, recover the name before inviting anybody new.
  - `POST /auth/devices` answers with `passkeys` beside `devices`. `person.devices()` of the page is now `person.ways()`.
- a4b5a59: A view's React component asks its fragment's server part over HTTP: `ClientContext.request(fragment, path, init)`, with the member's sign-in. The page uses it to show what a project's script answers.
- 5a414ad: The settings show one group at a time, listed with an icon in two parts, Options and Features.
  
  - `settingsGroup` takes an `icon` (a name of the kit's icons) and a `section`: `"options"`, or `"features"` when left out.
  - The kit has shadcn/ui's `Switch`, and the icons `bot`, `git-branch`, `history`, `palette`, `share-2` and `shield-check`.
- c7bb8ab: A command that needs the vault, whose person closes the question for its password, ends with `storage-refused` (reason `vault`) and says that the vault was not opened, in place of "Something went wrong". An entry of a menu can carry words that Find a Command finds it by, and Arrange Views lists its views by name.
- e15d370: `CopyValue`, exported for client halves: a value to copy with its Copy button, as the page's `CopyText` type draws it, with the button's words in the interface language. `CopyText` is now drawn by it.
- 05f29ce: `showView(view)`: a client half brings an open view to the front, its column unfolded, and the keys stay where the person has them.
- 0322780: People sign in to a host with a key of their own, without a password.
  
  - The host's keeper makes a one-time invite link for a name (`statewalker-invite`, in devkit.app.node). The person's browser makes a key pair, takes the name with it, and signs in by itself from then on. A link made with `--recover` replaces a lost key.
  - A deployment names its address in `AUTH_HOST` (`app.example.org`). Without it, people sign in only on the host's own machine.
  - The edge answers `POST /auth/challenge`, `/auth/enroll` and `/auth/sign-in`. `/.well-known/host.json` names the sign-in as `auth.signIn`.
  - `@statewalker/core.sdk/access/sign-in` has the person's side (`proofOf`, `inviteLink`, `inviteIn`), and `access/tokens` the host's (`issueInvite`, `readInvite`, `issueChallenge`, `readChallenge`).
  - The page shows a sign-in screen on a host without the development login. Its runtime is the signed-in person's, unless the address names another.
  - A runtime is created only under the name of the person who creates it, or of one of their teams. Before, any signed-in user could take an address under somebody else's name.
- f9644c8: A visitor who signs in with the passkey of a name they have already brings along the applications they made and those shared with them. Settings > You offers it, and the page names what was added.
- 6519ab0: The keys stay in the page when what had them is gone (an item done, a dialog or a help page closed). Find a Command lists views and commands by what they are called in the interface language and by other words for them. Signing in, the vault, a tab's buttons and the close button of a dialog (`nameDialogClose`) are in the person's language, also before the application is there.
- 5962306: The smaller things people met as they carried out the use cases in the kitchen sink application.
  
  - `AccessApi.writer` and `ProjectChanges.writer` answer who made the last change of a file: `Writer`, a member and, when an agent wrote for them, the agent.
  - `./addresses` of `system.files` has what an editor needs to offer files and headings: `best`, `slugsOf`, `isPicture`, `SHOWN`.
  - New File… completes a name without an ending to a page (`.md`) and says so; Rename asks once more before a file loses its ending. Dialogs and notices say a file's name and folder, never its address.
  - Enter in a one-line field of a view presses the only main button of its row.
  - New File… (Alt+N) and the other keys of Alt and a letter work while a text is written.
  - `system.agents` explains in Help how to choose a model and give its key.
  - A supervised runtime whose code changes closes its connections before its facet is aborted, so that open pages connect to the new code.
  - A slot's filling is asked for again each time the shown view's data has a new `outdated`.
  - A job done within five seconds, which waited for nothing, is not told to its starter.
  - A folder clicked in a project makes it the project its member works in.
  - Settings shows a person's own options first, and says for whom each value is.
- bb5c07f: Data files asked in SQL.
  
  - New fragment `org.statewalker.sql-tables`: **Query with SQL** in the menu of a CSV, TSV, Parquet, JSON, Arrow or Excel (.xlsx) file opens it as tables, with an editor that completes tables, columns and functions, and the rows below. Agents and MCP clients have the same by the commands `query`, `tables`, `save` and `stop`, with no page open.
  - Several files make one database: a `.database.json` file that names each table and its file, made from a selection of files or with **Add a File…**, changed in the view or by the commands `make` and `change`, and corrected when its files move. A `.sql` file opens with its text and asks the database of its folder. The rows of an answer are a table or a chart, and are saved as CSV or Parquet.
  - The engine is DuckDB as one WebAssembly build, in the page and in the fragment's Durable Object on Node, workerd and CellB. The host's entry gives it: `useDuckDb` of `@statewalker/fragment.sql-tables/engine`, with `workerdDuckDb`, `nodeDuckDb` or `fetchDuckDb`.
  - The code editor of `@statewalker/system.files` colours `.sql` files.
  - `@statewalker/core.shell.browser` exports `Chart`. A page whose server runs in its own tab hears that a file it wrote whole was saved: until now it waited for ever, a Word document's Save too.
  - Notebooks ask the same tables: a `sql` cell reads those of the first `.database.json` in its folder, else the data files there, beside the editor and in the built site, and `${…}` in it is bound as a value. `sql save` asks once, when the site is built: the page has the answer alone. A site whose pages ask as they run has DuckDB itself, with no CDN: an application ships it with `shipSite` of `org.statewalker.sql-tables`.
  - The data a script makes (`data/weather.json.ts` of `org.statewalker.scripts`) is a table as a file is. The view says when it was made and makes it again on demand; it is made again when the script or a file it read changes. Only a person's question runs a script: agents and schedules get what was made last.
  - New fragment `org.statewalker.sql-pages`: a `.sql` file whose queries name components is a page with titles, texts, numbers, choices, charts, tables and links. A choice is bound to the queries as a value, and agents read the page too.
  - Such a page takes input and changes data. `input` and `pages` give the queries `$name` values: a search as it is typed, a number, a date, the page of a long result. A `form` runs a data action, a script `<name>.action.ts` of the page's project, with what was entered; then the data that scripts make from the project's database is asked for again, and open pages show it.
  - Several queries stand in one text: Ctrl+Enter runs the one at the cursor, which is marked, or the selected text; **Run All** runs each, with a tab for its rows. Modelled on the SQL editor of [Duck-UI](https://github.com/caioricciuti/duck-ui) (MIT).
- 80eb730: Whoever opens a page without an account can press Start in This Browser: the application runs there alone, also without a network, under a name made from the browser's key, and the menu of applications lists those in the browser beside those on the server. Visitors may move one to the server later, where `AUTH_ARRIVALS` lets them and they have room, and take it back. In Settings > People a keeper finds everybody's applications, keys and storage, deletes applications, keys and accounts, sets limits, and cleans up visitors who did nothing for a while, once or every night
- f9644c8: The host counts what each application uses by day (storage, requests, traffic, time, database rows, model tokens), and Settings > Storage and use shows it to its owner. On an open host, visitors and people have a limit of applications and storage, which a keeper changes; a full storage takes no contents, while reading and deleting work. A fragment's server part counts model tokens with `ctx.used`.
- 44428c1: An application that runs on a server can be taken offline: Settings > Where it runs > Take Offline moves it, running, into the browser, and Bring Back returns it with what was done there. Meanwhile the server's page says who has it and since when, and can take its own copy back; the browser then keeps its work as an application of its own.
- b41ed73: What the third review of the kitchen sink application found.
  
  - A kind of storage nobody can write in says so (`StorageType.readOnly`, `ProjectFiles.readOnly`). An editor's view with the datum `locked` lets nobody type, and the page tells why.
  - `InstanceContext.watch` hears every file under a folder when its URI ends with "/", and tells which file changed.
  - `openFile` has `ownTab`: the tab that has the file already, else a new one, for a place to work at (a problem, a failed test).
  - A language server made of a command checks a file again with `recheck`. Undo and Redo of a new name take the other files along, and a refused name is no longer said after the next one.
  - `plainLine` (`@statewalker/system.files/addresses`) gives a line of Markdown in the words its page shows.
  - "Move to…" in the File menu is called "Move This Application…".
- 458e78a: An editor's tool may have a value: `EditorTool.value` is a choice, a number or a text, and the page draws it in the toolbox, the "…" menu and the menus. `run` is left out on such a tool. The zoom, the page number, the paragraph's style and the count of changes are tools now, so a bar without room puts the choices in "…" and keeps one row. `Frame`'s `bar` is optional, and `ZoomControl`, `PageControl` and `ThumbnailsToggle` of `@statewalker/fragment.office/frame` are gone.
  
  Tools `atSelection` stand beside what is selected, which an editor tells with `context.selection`: in a text behind a handle in the margin before the paragraph (a click, or Alt+F10), on a canvas beside the shape. The Word and the Markdown editor have the handle; the rich text editor's own opens the marks too, and its bar over selected words is gone.
- 52e8000: Two file panes, side by side in the centre (`ShowPanes`, View › Two File Panes): a file opened from one shows over the list of the other, by the mouse or the keys, and Escape brings the list back. F5 and F6 copy and move to the opposite folder. Each page keeps its own folders in them. A client half makes such a pair of its own views with `opposite` in `SurfaceInfo`, and `openOpposite` of the shell. An entry of an application's `layout` may give a `place`, as a view type does: beside another view, floating, with a size.
- c807eae: Two people who type in one file lose nothing (at the very same place, their letters may mix).
  
  - A view type names the fields several people write in place in `texts`: a write over a text someone else changed since is refused `stale`.
  - `draftText` puts both changes together and writes again; `sent` runs a Save once all that was typed is taken. `mergeTexts` and `textEdits` are new.
  - Undo in the text editors takes back one's own typing alone.
- 3ffedd4: What people met as they carried out the use cases (`docs/use-cases.md`) in the kitchen sink application.
  
  - Each member has a main explorer and File Properties of their own: `isMainExplorer`, `isExplorerId` and `isProperties` tell their views, whose ids are `explorer` and `properties` for the owner, `explorer:<name>` and `properties:<name>` for another member. `AccessApi.who` answers the caller's user and level.
  - Somebody who only reads opens files and folders, in editors that say so (`InstanceContext.reading`). Once they may write, their page starts again, so that nothing they type is refused.
  - `Workbench.onActive` tells whose page brought a view to the front.
  - The model's key is set in Settings beside the model; `configured` says whether both are there, `needs` which is missing. A setting with `scope: "user"` is offered for its user alone.
  - Deleting several files goes on after one that fails and answers it in `failed`. A fragment that provides `FileDeletes` has the question say which other files go too.
  - Edit's Cut, Copy, Paste and Delete act on the text while one is edited.
  - An application built for a supervised host has its storage backends: `buildRuntimeRelease({ setup })`. S3 says `no-s3` where a host has none.
  - A refused argument is named as it was written, with its slashes.
- fd25a92: Fixes from an audit of the views in all the applications.
  
  - A dialog, and the settings, show on the page whose command asked, not on every page of everyone. A call with no page asks on every page, as before. Views' data: `onPages` beside `dialog`; `on` in the settings.
  - `ShowSettings` takes a `group` to open at. PeerShare and the chat link to theirs.
  - The chat says before a message is sent why no agent answers.
  - The preview follows projects made and removed. The Problems view also lists the errors of the files open in editors.
  - Views opened at the end share one column instead of one each, and the tab on show at a side says its title.
  - File panels keep the names in a narrow column. Properties shows its buttons only for something selected. A page of the settings shows the groups that belong to it.
  - An editor names its file to a screen reader and no longer repeats its title above the text (`editorHead` of core.sdk's A2UI views).
  - Forms of File sync, Search and Sandbox take a path as it is shown (`/notes/docs`; `typedUri` and `shownPath` in core.sdk). A process's fields read as words.
  - The text colour of secondary texts has more contrast, and an application without a favicon has one of its accent and its first letter.
- 07209f0: `unsavedEdits.leave(uri)` says that a document was closed with edits its file does not hold, and `useUnsavedLeft` asks for it: its versions no longer say that nothing changed (#1106).
- 6b199ad: A view type says where its views would like to open: `viewType({ place })` takes one wish or a list, a zone (`main`, `side`, `aside`, `floating`) or a side of another view type's open view, and the page uses the first that can be met. The hub sends every surface its view type's name, and its `place`, at `/surface`.
- 5afe9d9: A view can hold what other commands show.
  
  - A view type declares `slots`, drawn with the `slot(id, name)` builder. `ctx.runtime.run(Command, args, { target: { slot, in: viewId } })` shows the command's view there, as a copy of its own; the command needs no change when it opens its view with `ctx.get(Views).open` and returns the id that gives. A target may also be a place on the page.
  - The runtime records what is in what: the same call or view is not shown inside itself, views go 3 slots deep, and an outermost view holds 20. A link stands for what is not shown.
  - `CommandScope` has `target` and `within`; `ViewsApi.open` takes the call's place, and `ViewsApi.admit` is new and optional.
  - `ViewsApi.update(id, fields, { copies: true })` reaches a view's copies in slots too. Within a call with a target, `ctx.get(Views)` takes the id the call gave its view for the copy's: a subscription that outlives the call uses `workspace.require(Views)`.
  - The commands that open Git, Problems, Comparison, Preview, Versions, Sync and Jobs views answer with the id of the view they opened, in a slot too.
- 1034e1d: A view keeps its state when its tab goes behind another, and starts from it wherever it is drawn again.
  
  - The page keeps where every view is scrolled, with no work from its fragment, and puts it back: another tab, Back and Forward, a phone's tabs, a page loaded again, another page of the same member.
  - The runtime holds each state in a view object of the member's own (`viewStateId`), which no other member sees. It is told soon after a change, and at once when the view loses the focus, is hidden or closes. `ViewsApi` has `keepState`, `openStates` and `moveStates`; the workbench has the commands `keep-view-state` and `open-view-states`. At most 100 states and 1 MiB are kept for a member, 64 KiB for a state.
  - A client half keeps its own parts with `InstanceContext.state`, a React component with `useViewState` or `useInstanceState` (`@statewalker/core.shell.browser`).
  - Code editors keep their selection, their folds and what can be undone (`createCodeEditor`'s `state` option); the rich-text editor its cursor and its reading view; the PDF and Office viewers their page, zoom, turn, thumbnails and sheet; forms what is typed in them and not sent.
- 89a7782: A client half's component hears the changes of a file it shows beside its own: `InstanceContext.watch(uri, changed)`. The page's styles draw a note shown inside another.
- 7f1f769: An owner can invite people to their workspace, where the host's keeper allows it (`AUTH_INVITES=1`). View > Team makes a link for one person, with a role and a time limit; the Invitations view tells what became of each and cancels one.
  
  - `POST /auth/invite`, `/auth/invited` and `/auth/decline`. The host signs the link and gives it to the owner's own page only: an agent, or the code of a runtime, cannot make one. The runtime keeps a record without the link. Taking the link gives the person the role it was made for.
  - `Members.invites` and `Members.cancelInvite` (`@statewalker/core.sdk`), for fragments; the runtime methods `invites` and `cancelInvite`.
  - The page of an invited person says who invites them and to what, with Join and Decline.
  - The page of a workspace opens for the people it is shared with. Before, it started for its owner only.
  - A refusal with status 409 or 410 now has the code `conflict` or `gone`.

### Patch Changes

- eb67f01: A column at the side takes the width the application's layout gives it, and one opened later takes its
  room from the centre, not from the column at the other side.
- c91ec6a: The workbench knows the project each member works in: that of the file they last brought to the front, or the one they chose since in a view (`WorkbenchApi.projectOf`, `workOn`, and the change `ProjectChosen`). Views of one project follow it, those of a member who only reads too: the page tells its own view which file is in front. The kit has the icon `pin`.
  
  A notification with a `key` takes the place of the earlier one of that key, and `WorkbenchApi.withdraw` takes it back.
- 296702b: Icons for moving through pages and changes, zoom and rotation (`chevron-left`, `arrow-down`,
  `zoom-in`, `zoom-out`, `rotate-cw`, `file-diff`, `message-square`, `corner-down-right`,
  `external-link`), and the page's styles for a rich text's code field.
  
  The toolbox puts a view's own controls right after its tools, on as few rows as they need; an
  editor's menus take the second row of a phone's header whole; every editor starts at the same distance under its tab.
- c96eb1e: What the eighth review found. A side of the page keeps its width when its views change with the place, in place of taking that of the next view; a heading without a text is not drawn, so that nothing empty is read out.
- f5c1200: The parts of a panel are drawn without frames, as development environments draw them: `Section` (a title with its actions, its content, a thin line from the part before) in place of cards, and editors that reach their panel's edges. A view asks for that with the class `sw-flush`.
- 2dd2c9a: What the agents' fourth review found. Words typed in a Word document are there again when the page
  ended before they were saved, until they are discarded or the person signs out, which now deletes
  the browser's databases named with `PERSONAL_DATABASE`; a phone says that they are not saved. A text too long for an
  editor says so in place of an empty page. "Run in This Workspace" shows the request it makes; All
  Views and the search of the settings find the Fragments page; the question before an install, and a
  page opened in the help, have the keys; Escape closes the help. Problems no longer says that no
  project has a builder while it has not read them, its notices name the project, and `build` takes
  `unasked` for a build nobody waits for. Search offers the folder of the file in front and shows the
  words of Word and PDF files without signs. An upload can be answered file by file, a dialog's choice
  may say what it means (`help`), and two views of files of one name name their folders.
- 07209f0: `menuPaths()` tells where each entry of the menu bar is, with the submenus an application's places make, so the help says "View › Share › Team" (#1115). Cancel is the last button of the password dialog too, and on a phone the buttons of every dialog are in the same order, the main one first.
- a21c2b1: The hub's view tabs and typed changes (statewalker-root#1007, ADR fragment-declaration-api, points 5 and 12). `ViewType` carries `title`, `icon` and `on`; the hub sends each surface its type's title (as its `load` translated it) and icon in its data model at `/surface` (`SurfaceTab`), and the page names a tab no client half describes from it, so an A2UI-only fragment needs no client half. Typed changes go out on the workspace (`Workspace.publish`, `onPublish`), from an adapter's `publish` or a server part's `ctx.emit(changed(Token, payload))`; the runtime holds one subscription per workspace and the hub reloads each open object whose type declares the change once per turn, however many came (`RuntimeViews.changed`). `reloadOn` is deprecated.
- 27db73a: Git works in a folder of the person's computer, where the browser allows no `.git`: the workspace keeps the history.
  
  - `system.files`: the `.git`s made in a picked folder are kept in the workspace and found in their folders by every operation; `ProjectFiles.keepsGit` says so of a Mount, and a runtime's export carries them. Unmounting the folder says that its history stays; one picked by a browser that forgot it is offered the histories whose files it has (`mount-storage`, `configure-mount`).
  - `core.host.browser`: `folderHandles.keep(folder)` answers the key a picked folder has, the same when it is picked again.
  - `core.host.browser`: a folder of the computer moves whole or not at all. One with a `.git` made by git there lost it in a rename, a move or a deletion to the trash.
  - `core.shell.browser`: picking a folder that was picked before keeps its key, so what the workspace keeps about it is found.
- 459adc1: Folders with thousands of files open in about a second, and clicks no longer wait for them.
  
  - A storage's listing goes in pages of up to 2 000 entries, and the folder is read once for all of them (`pagedList`, `@statewalker/core.sdk/files`).
  - A folder kept by the browser asks for its files' sizes and dates 64 at a time (`DirectoryFiles`, `@statewalker/core.host.browser`).
  - The explorer, its breadcrumb and the file panels list a folder again only after a change in it, not after any change in the workspace.
  - `Resource.memo` no longer keeps a promise that failed: a file read while its storage was away opens once the storage is back.
- 4be2752: A large upload no longer ends the server: files over 8 MB travel as bytes to the content route, one
  of more than 100 MB is refused by name while the others arrive, and the edge answers 413 to a body
  over 32 MB of JSON or 100 MB of bytes.
- d7fb7b5: A notification marked `quiet` is listed by the bell without a toast: what the settings under Notifications ask for a kind set to "List only".
- fabaffa: The bell says a repeated notice in one line, with how often it came. The help has the CORS rule a bucket needs, to copy.
- dc68878: A bell in the page's header lists the notifications after their toasts are gone: how many are new, what each said and when, and its buttons while the runtime still holds it. The list is kept in this browser, for 30 days and at most 100. A runtime that started again no longer has its first notifications taken for ones already shown. The kit has the `bell` icon.
- 03f21ff: Markdown files open as rich text by default, where an application has it: the setting `system.files/markdown-editor` is now `org.statewalker.portable-text/editor` (`MARKDOWN_EDITOR_SETTING`). New entries `./code-help` (completions and problems for code inside a file) and `./diagrams` (who draws a diagram's text). The page's styles have special blocks and a cell's code.
- 3d6d5c4: A file opened from a view beside the files (a search result, a collection, a note's list) goes to the tab that shows it already, in place of taking the tab in front (#1105).
- e6e2aea: The page reconnects however long its server was away, and signs in again when a connection is refused for its token: its views and its storages stopped trying after the first failed attempt. The header says how the connection stands, and while the server does not answer, a toast says what that means, with Try again. `@statewalker/core.shell.browser/connection` exports `pageLink` (`PageLink`, `LinkState`).
- 2d4ec67: The page no longer flickers between two sizes at a fractional display scale or zoom: a dock a fraction of a pixel larger than the window gives the page no scrollbar.
- 69eb9e6: A page open for longer than its session (an hour) keeps working (statewalker-platform#599): it signs in again ten minutes before the session ends, or when a call is refused for its token after the computer slept, and its views' connection moves to the new session once what runs on it is answered. The links it narrowed (a sandbox's) follow. A person the host does not know any more is told that they have no access, instead of a server that does not answer. A tab that runs the platform itself gets a token that lasts as long as the tab. `SESSION_TTL` (core.sdk) says how long a session holds.
- 5711ea3: The icon of the place somebody is in brings its first view back (the files, after a search was opened over them), also once they have been in another place.
- 734a0fa: The peer range of `react` and `react-dom` is `^19.0.0`, which these packages need. It said `>=18`, but an install with React 18 failed.
- a4f8e7a: What the agents' review of the kitchen sink found, mended. Undo keeps one's own words while others write in the page; Escape leaves a table's cells, and a closed dialog gives the keys back; a server that runs no scripts says so in the page, the schedule and the deployment; notices of processes say how a run ended (`JobInfo.outcome`) and go once their request is over; members who only read are asked in dialogs too, and tick no tasks; a chart follows its table; a live cell says that it can't ask the network; the view of deployments has the visitors' address to open and copy.
- e7b63ca: The page's styles draw the rich-text editor's field for Markdown it has no blocks for (`.sw-pt-source`).
- 447ada6: Floating windows of the dock behave: they stay under dialogs and menus and inside the page, come back after a reload even when every view floats, and are never where a new view opens. A client half says `embeds: true` for a view that shows an embedded page, which is then not loaded again when its tab is hidden or moved.
- 30320ac: What the second review of the kitchen sink application found. A view that the runtime brings to the front waits behind while a person writes, and takes the keys when that person's own call opened it. The phone's drawer closes with the view it was opened for. A command's `keywords` come with the menu items of its registry (`menus()`), are translated, and find it in the list of commands. Find Files marks the folders that hold a copy (`copy`), such as what a deployment made.
- 4e42a10: Showing a view that is already open behind another tab brings it to the front: from the menus, their keys, the status and activity bars, a notification's button, the explorer's context menu and the Jobs list. Only the page that asked moves, except for the commands that already brought their view forward on every page (opening an editor, a chat or a process view). `Workbench.focus(surfaceId, { user, page })` brings a view to the front on one page of one member, and `Workbench.focusOutput` does it for a command's output.
- 8188b94: A storage that isn't ready doesn't hold up the page. A mounted S3 bucket whose key is in a locked vault left the page blank, since the question for the vault's password could not be drawn before the start was over.
  
  - The page starts without a view of its layout, a tab kept from before or a client half that takes more than two seconds to open: it comes when it is there.
  - A question for the vault's password that a page was closed on is put to the next page, and a file's call to a closed page fails at once. What failed while no page was there is read again once one is.
- 0714178: An application's page, and a fragment's archive, can use a package whose modules import a stylesheet (Observable's inputs): the build leaves the stylesheet out instead of failing. The page's styles have those of a live cell in a note.
- 458e78a: The row of tools no longer stops the page on a small screen: tools whose width depends on which others are shown made it count them for ever.
- 07209f0: A setting may say what it lacks on this host (`SettingSpec.lacks`: a text and when it holds), and the settings show it under the setting: the search by meaning without a model (#1109). "Editor for {types}" names the editors in the interface language (#1112).
- 07209f0: A settings group may say that its settings count for everyone though the owner keeps them (`everyone: true`), and its page no longer calls them "Your own settings": the agents' model (#1113).
- 6b9901d: Typed results and error envelopes on every wire (statewalker-root#1006, ADR fragment-declaration-api, point 10). The JSON API, a command's routes and the edge answer every failure `{ error: { code, message, data? } }` (it was `{ error: <message> }`): a command's failure with its code and status (`invalid-input` 400 with `data.problems`, a declared code 422, `internal` 500), a refusal with the code of its status (`bad-request`, `unauthenticated`, `forbidden`, `not-found`, `method-not-allowed`). The OpenAPI document gives each http-exposed command its `200` (its output), `400`, `422` (`oneOf` its declared errors' envelopes), `500` and `403`. MCP tools carry their `title`, an `outputSchema` (a non-object output wrapped as `{ result }`) and their declared codes in the description; a result is `structuredContent`, a failure `isError` with `structuredContent: { code, data }`. core.sdk's `failureOf(body, status)` turns a failed reply into a `CommandFailure`; `testApplication`, the devkit's clients and the page throw it, with `code`, `data` and `status`.
- 98a342a: A notification that its sender takes back, such as "Working on it…", goes from the page at once, and not only from the bell's list.
- Updated dependencies [e22d5d6]
- Updated dependencies [05f29ce]
- Updated dependencies [7215222]
- Updated dependencies [73f0dc1]
- Updated dependencies [2eaa9b2]
- Updated dependencies [0e19564]
- Updated dependencies [3c1419c]
- Updated dependencies [6f04cf7]
- Updated dependencies [44428c1]
- Updated dependencies [f9644c8]
- Updated dependencies [1c1019d]
- Updated dependencies [27bc444]
- Updated dependencies [431fa2f]
- Updated dependencies [4bd9aa4]
- Updated dependencies [4bd9aa4]
- Updated dependencies [05f29ce]
- Updated dependencies [62d7171]
- Updated dependencies [5723ec7]
- Updated dependencies [5787f03]
- Updated dependencies [b050ada]
- Updated dependencies [b4bc121]
- Updated dependencies [e0d9777]
- Updated dependencies [406e42d]
- Updated dependencies [296702b]
- Updated dependencies [79d4a8a]
- Updated dependencies [e20ed3f]
- Updated dependencies [b62e99d]
- Updated dependencies [9206612]
- Updated dependencies [da76325]
- Updated dependencies [c91ec6a]
- Updated dependencies [e4fc714]
- Updated dependencies [d9eca5b]
- Updated dependencies [f9644c8]
- Updated dependencies [c807eae]
- Updated dependencies [b889a2d]
- Updated dependencies [c9b8dbc]
- Updated dependencies [88afe55]
- Updated dependencies [296702b]
- Updated dependencies [9e99dc2]
- Updated dependencies [a392c9d]
- Updated dependencies [fb0c1e0]
- Updated dependencies [0cc333f]
- Updated dependencies [ef524ae]
- Updated dependencies [27db73a]
- Updated dependencies [c290766]
- Updated dependencies [4eb4072]
- Updated dependencies [fabaffa]
- Updated dependencies [63f03d8]
- Updated dependencies [2644e21]
- Updated dependencies [aae07d5]
- Updated dependencies [f29a7e5]
- Updated dependencies [f5c1200]
- Updated dependencies [7e09c25]
- Updated dependencies [4ccd747]
- Updated dependencies [2dd2c9a]
- Updated dependencies [8531dbc]
- Updated dependencies [ec68aa4]
- Updated dependencies [c9df45d]
- Updated dependencies [e6c6550]
- Updated dependencies [ac7dfa5]
- Updated dependencies [75919ce]
- Updated dependencies [e48e682]
- Updated dependencies [eba26b0]
- Updated dependencies [07cf1a6]
- Updated dependencies [07209f0]
- Updated dependencies [6b517ba]
- Updated dependencies [9b8d106]
- Updated dependencies [a21c2b1]
- Updated dependencies [05f29ce]
- Updated dependencies [ef524ae]
- Updated dependencies [3a39de4]
- Updated dependencies [2d3f975]
- Updated dependencies [377ed2e]
- Updated dependencies [27db73a]
- Updated dependencies [b5dad27]
- Updated dependencies [459adc1]
- Updated dependencies [4be2752]
- Updated dependencies [297444f]
- Updated dependencies [8e05b9f]
- Updated dependencies [70cf1f6]
- Updated dependencies [c77dda1]
- Updated dependencies [a895ff7]
- Updated dependencies [3568a7d]
- Updated dependencies [615636d]
- Updated dependencies [de123af]
- Updated dependencies [44428c1]
- Updated dependencies [3a23980]
- Updated dependencies [d330079]
- Updated dependencies [020efa4]
- Updated dependencies [9996514]
- Updated dependencies [8188b94]
- Updated dependencies [8917071]
- Updated dependencies [54c136f]
- Updated dependencies [e983617]
- Updated dependencies [dc68878]
- Updated dependencies [03f21ff]
- Updated dependencies [2046585]
- Updated dependencies [ba3dac1]
- Updated dependencies [f0bbe19]
- Updated dependencies [b25ab29]
- Updated dependencies [7443506]
- Updated dependencies [41c9fb1]
- Updated dependencies [47bf645]
- Updated dependencies [78b2326]
- Updated dependencies [85aad98]
- Updated dependencies [431fa2f]
- Updated dependencies [4a4eee4]
- Updated dependencies [0c50753]
- Updated dependencies [44428c1]
- Updated dependencies [69eb9e6]
- Updated dependencies [e4abce8]
- Updated dependencies [3a70700]
- Updated dependencies [e20ed3f]
- Updated dependencies [b60b78b]
- Updated dependencies [4b222ad]
- Updated dependencies [f0bbe19]
- Updated dependencies [e20ed3f]
- Updated dependencies [315dd96]
- Updated dependencies [d2ff063]
- Updated dependencies [46455e2]
- Updated dependencies [734a0fa]
- Updated dependencies [7a4afd1]
- Updated dependencies [5290d7e]
- Updated dependencies [6342ebe]
- Updated dependencies [36505e5]
- Updated dependencies [2974a32]
- Updated dependencies [a4f8e7a]
- Updated dependencies [ea96f00]
- Updated dependencies [56dd0c8]
- Updated dependencies [6af4e94]
- Updated dependencies [9fdb4af]
- Updated dependencies [447ada6]
- Updated dependencies [d0271e4]
- Updated dependencies [a4b5a59]
- Updated dependencies [1701963]
- Updated dependencies [a4b5a59]
- Updated dependencies [30320ac]
- Updated dependencies [5df17aa]
- Updated dependencies [5a414ad]
- Updated dependencies [c7bb8ab]
- Updated dependencies [f53d52a]
- Updated dependencies [b15a678]
- Updated dependencies [4e42a10]
- Updated dependencies [0322780]
- Updated dependencies [98a342a]
- Updated dependencies [9b8d106]
- Updated dependencies [f9644c8]
- Updated dependencies [6519ab0]
- Updated dependencies [5962306]
- Updated dependencies [ded7ce3]
- Updated dependencies [80eb730]
- Updated dependencies [8188b94]
- Updated dependencies [f9644c8]
- Updated dependencies [711d63a]
- Updated dependencies [44428c1]
- Updated dependencies [b41ed73]
- Updated dependencies [297444f]
- Updated dependencies [e76cd4f]
- Updated dependencies [dfb2347]
- Updated dependencies [458e78a]
- Updated dependencies [458e78a]
- Updated dependencies [b9169a8]
- Updated dependencies [52e8000]
- Updated dependencies [c807eae]
- Updated dependencies [06b3ece]
- Updated dependencies [3b95c06]
- Updated dependencies [24191dc]
- Updated dependencies [37c79b5]
- Updated dependencies [ef524ae]
- Updated dependencies [0ec70ff]
- Updated dependencies [f7c3e4e]
- Updated dependencies [40181f0]
- Updated dependencies [8e4602b]
- Updated dependencies [42c7c32]
- Updated dependencies [3ffedd4]
- Updated dependencies [fd25a92]
- Updated dependencies [fbf0c3b]
- Updated dependencies [3e69c3e]
- Updated dependencies [447d8b1]
- Updated dependencies [6b199ad]
- Updated dependencies [5afe9d9]
- Updated dependencies [1034e1d]
- Updated dependencies [4e210d4]
- Updated dependencies [89a7782]
- Updated dependencies [07209f0]
- Updated dependencies [07209f0]
- Updated dependencies [6b9901d]
- Updated dependencies [51df3a4]
- Updated dependencies [f29f334]
- Updated dependencies [ff959f3]
- Updated dependencies [7f1f769]
  - @statewalker/core.sdk@0.1.0
  - @statewalker/core.host@0.1.0
  - @statewalker/system.workbench@0.1.0
  - @statewalker/core.ui.view-shadcn@0.1.0
  - @statewalker/core.host.browser@0.1.0
