# @statewalker/system.files

## 0.1.0

### Minor Changes

- 73f0dc1: A tool's call is an agent's act, also when its MCP client holds the person's own token: `byAgent(scope)` tells it, through nested commands too. Where no policy (`AgentGate`) asks about agents' calls, an agent's `confirm: false` is not taken: the command asks the person, and when nobody is there to answer, it fails, changes nothing and says what to do next. Deleting for good asks for every agent, and so does replacing files by a copy or a move (`agentMay`).
- 2eaa9b2: An outside agent carries out more by itself. `AgentGateApi` takes `instructions`: what an MCP client is told with `server/discover` (addresses, approvals, the agent plugins' instructions). The questions of the files commands (Delete, a name) are asked in band when the call's client answers that way, instead of failing without a page. `.csv` and `.tsv` files have their media type.
- bf939c8: `BuiltPage`: an adapter that says how a file which a project's build makes a page of (a notebook) is shown as that page, so that an editor puts the page beside the text.
- 62d7171: A text shows views: a `view` block of a Markdown text names a command and its arguments, and `![Plan](plan.pdf)` names a file. What they give is drawn in the text's place for it.
  
  - A slot may name its own call (`ViewSlot.call`), which `ViewsApi.fill` runs as the member whose page draws it. The page names the slot alone, never what is run. Only commands with `access: "read"` that declare `embed` run.
  - A command declared `embed: "at-once"` runs as the text is drawn; one declared `embed: "once-asked"` waits until the reader chooses *Show*.
  - `system.files/show-file` shows a file to read: with the view a fragment provides for it (`Inline`, a new well-known view, "inline"), else its viewer, else its name.
  - The calls of a text are found on the runtime by `@statewalker/system.files/embedded-calls` (`slotsIn`), on the page by `@statewalker/system.files/embeds` (`callIn`, `fileIn`, `slotOf`).
  - A client half draws a slot in an element of its own with `InstanceContext.embed`; a React component with the shell's `Embed`.
- 9f71cb7: `edit-document` changes workbooks, CSV files and presentations too: the edits `set-cells`, `add-rows` and `add-sheet`, and `replace` on slides and their notes. A `DocumentEditor` says with `stale` how many formulas lost their results. `./csv` gives `separatorOf`.
- b050ada: Views draw charts: `chart(id, bind("/costs"))` of `@statewalker/core.sdk/a2ui` draws rows as bars, lines, areas or dots, with the same rows as a table.
  
  - `chartData(spec)` gives what a `ChartSpec` draws, or why nothing can be drawn.
  - The page's component is `Chart`, in the colours `--chart-1` to `--chart-8` of `styles.css`. Observable Plot is loaded with the first chart.
  - `@statewalker/system.files/csv` reads a CSV text into rows (`parseCsv`, `decodeText`).
  - `@statewalker/core.ui.view-shadcn` has the icon `chart-column`.
- bdc3bec: `@statewalker/system.files/code-editor` exports `codeAppearance(language)`: the editor's look (the language's mode, colours, theme and line numbers) for a view that only shows code.
- ea96f00: Breakpoints of the code editors, and a code editor's own acts.
  
  - `@statewalker/system.files/breakpoints` keeps the lines marked in the code files in the browser, per runtime (`breakpointsOf`, `toggleBreakpoint`, `onBreakpoints`), and `./breakpoint-gutter` shows and sets them beside the line numbers.
  - `createCodeEditor` takes `acts` (tools that run on the editor, each with its key and its menu item) and `status`. The status bar shows the line, the column and the language, and brackets close as they are typed.
- 9f71cb7: A file of code is read as a document by its symbols: a section for each function, class or type at its top level, its key the name, `code: true` on it. `./content` exports `isCode`.
- 296702b: `@statewalker/system.files/cells` (`provideCells`, `cellsDrawer`, `isCell`) lets a preview draw the
  live cells another fragment runs, and `code-editor` exports `codeColours(id)`. The code editor's
  Save, Go to Line and folds are tools of the page, no longer a button under the text. The File menu
  starts with an editor's Save, and the View menu has groups for layout, pages, changes, zoom and cells.
- e4fc714: A project whose manifest is not a JSON object says so: `ProjectData.damaged`. Until now it looked like one with an empty manifest, so what it sets seemed to be unset.
- c807eae: A key typed for something else answers no question.
  
  - A dialog with `interrupts` (an agent asks) gives the keys to none of its buttons.
  - Cancel is the last button, and has the keys where the answer can't be undone.
  - A dialog that closes gives the keys back to what had them, and a view opened by a command takes them.
  - The approval of `system.files/write` shows the lines that change.
- c9b8dbc: Files and folders dragged from the computer onto the explorer or a file panel are uploaded there, and dragging a selected row takes the whole selection.
  
  - `core.shell.browser`: `useDrop` takes files of the computer with `onFiles`; `droppedFiles` reads a drop with its folders. A page refuses such files where no view takes them, so the browser no longer opens one in its place.
  - `system.files`: `Upload` takes files in folders (`photos/a.jpg`), empty `folders` and `onClash`. Uploading onto a name that is taken now asks whether to replace it, keep both or skip it, where it was written over before; without a page and without `onClash` it is refused (`unavailable`). `PlaceFiles` settles the names of files before they are sent.
  - A file whose name holds `#`, `?` or `%` opens, copies and moves under its whole name: `list`, the tree and the file commands give its address escaped.
- ccfe8f2: `EditFile` (`system.files/edit`): replaces exact texts of a text file and leaves the rest as it is, for people's programs and agents. All the edits are made, or none.
- 88afe55: `EditDocument` and `NewDocument` change and make files that are no text, for people, agents and MCP. The fragment that knows a format gives a `DocumentEditor` for it, on a file's bytes.
  
  A fragment tells what a call of its command would change with a `CallPreview`, and the approval of an agent's call shows it: a dialog may have `changes`, lines before and after.
- a392c9d: A toolbox, menus and shortcuts that follow the document worked in. They come with its editor and go with it; Undo and Redo stay in the Edit menu, greyed when there is nothing to undo.
  
  - `InstanceContext.tools(tools)` (`@statewalker/core.sdk/client`): an editor or a viewer gives the page its tools (`EditorTool`). A React component uses `useDocument` and `ToolControls` (`@statewalker/core.shell.browser`).
  - `createCodeEditor`'s `tools` and `more` options (`@statewalker/system.files/code-editor`): Undo, Redo, Find and Save, and an editor's own.
  - A key pressed in a document no longer runs the Edit menu's shortcut for the file selected in the explorer: Delete on a spreadsheet's cell asked to delete the file.
  - Icons `undo-2`, `redo-2`, `bold`, `italic` and `code`.
- c290766: Fragments tell the explorer what they know about files, by providing `FileProgress`, `FileStatus`, `FileFields`, `FilePreview` and `FileActions` of `@statewalker/system.files/api`. The tree and the panels show a badge and a progress bar, File Properties shows everything, and the context menu adds the actions offered on the selection. The commands `system.files/info` and `system.files/actions-for` give the same to a page or an agent, as the caller. `useContextMenu` takes the items to ask for when its menu opens.
- 5506334: `@statewalker/system.files/addresses`: how a link in one file of a project names another (`hrefTo`, `pathOf`, `splitHref`, `addressOf`), and a note's name (`isNote`, `nameOfNote`).
- fabaffa: Files as a person meets them. A name that can't be used is asked again with its reason, and is selected without its extension (`DialogInput.select`). Delete says in plain words what goes, with the number of files in a folder. `copy-to`, `move-to` and `paste` ask once about the names a folder has already, go on after a failure and answer `failed` beside `done`; a file is replaced only by one that is there whole, and none of those moved replaces another one. A file that is no text says so, with Download, instead of opening in the text editor.
- 63f03d8: A fragment shows something in a slot of other fragments' views: `filling(Command, { slot, args })`, as it adds an item to another's menu.
  
  - `args` gives the command's arguments for one view, from its params, or `undefined` for nothing there. It is asked each time the view loads.
  - Each filling is a slot of its own, so the rules of a text's calls hold: only commands with `access: "read"` that declare `embed` run, as the member who reads, and never inside themselves.
  - `BELOW_FILE` (`@statewalker/system.files/api`) is the slot under a file in its editor. An editor of your own offers it with `slots: { [BELOW_FILE]: { many: true } }` and `slot("below", BELOW_FILE)`.
  - A command shown in a text may declare `embedIn`, the name of its argument that takes the address of the file the text is in where the text leaves it out.
- aae07d5: First release of the platform's packages on npm (statewalker/statewalker-root#952): the core packages (`core.sdk`, `core.host` and its three hosts, `core.shell.browser`, `core.ui.view-shadcn`), the application builder for Node (`devkit.app.node`) and the `system.*` fragments, enough for an application to build and boot from npm.
- 7e09c25: Two folders kept the same, on any storages (`@statewalker/fragment.folder-sync`).
  
  - Synchronize With… in a folder's menu pairs it with a folder of any storage. Changes are copied both ways as they are made, and both folders are checked whole every 15 minutes (a setting).
  - A file changed in both folders is left as it is until a person chooses a version. Many files deleted at once wait for a yes.
  - Both folders have an icon in the explorer that opens a box with the other folder's path. A run shows its progress, and the Synchronized Folders view lists every pair.
  - The engine alone, `openSync` of `./engine`, works on any three `FilesApi`.
  - `system.files`: `FileMarks`, a kind of file information for lasting properties of a file (an icon, lines, buttons), answered by `info` as `marks`. The explorer draws them in its rows and in File Properties.
  - `core.ui.view-shadcn`: `Popover`, and the icon `arrow-left-right`.
- eba26b0: The files panels show what a version control knows of the files (statewalker-platform#806).
  
  - `system.files`: a status may have a `sign` (one to three characters shown instead of its word) and a `tone` (`added`, `modified`, `conflict`, `ignored`), a mark a `text` beside its icon (`ok`: green), and an offered action a `submenu`.
  - `system.files`: `FileBaseline` and the command `system.files/baseline` give a file's base version; `createCodeEditor` takes a `baseline` (`baselineOf`) and marks the added, changed and removed lines, and `rebase()` asks for it again. `./baseline` has what an editor's view type needs for that.
  - `system.explorer`: the names take the tone's colour, and a row shows the sign and the mark's text.
  - `core.shell.browser`: an offered context menu item may be under a submenu. `usePanelTools` gives the page the tools of a panel at the side: the toolbox and the menu bar show them while it is in front, then the document's again.
  - `core.ui.view-shadcn`: icons `git-merge`, `git-commit`, `eye-off`, `plus`, `minus` and `history`.
- 07cf1a6: A version of a git repository opens as a read-only folder beside the repository's own.
  
  - `org.statewalker.git/open-version` mounts a commit, a branch or a tag next to the project (`doc-ab34eh1` beside `doc`), read from git's objects without a copy; `close-version` takes it away, and one unused for a day goes by itself. An opened commit in the Git panel has the button, and its history lists older commits on request.
  - A mount may show folders of other mounts (`shows`): read-only, readable by those who may read these folders, in no profile and no export. `workspace.storages()` lists the mounts without them.
  - A kind of storage may serve its files itself (`StorageType.open`).
- 27db73a: Git works in a folder of the person's computer, where the browser allows no `.git`: the workspace keeps the history.
  
  - `system.files`: the `.git`s made in a picked folder are kept in the workspace and found in their folders by every operation; `ProjectFiles.keepsGit` says so of a Mount, and a runtime's export carries them. Unmounting the folder says that its history stays; one picked by a browser that forgot it is offered the histories whose files it has (`mount-storage`, `configure-mount`).
  - `core.host.browser`: `folderHandles.keep(folder)` answers the key a picked folder has, the same when it is picked again.
  - `core.host.browser`: a folder of the computer moves whole or not at all. One with a `.git` made by git there lost it in a rename, a move or a deletion to the trash.
  - `core.shell.browser`: picking a folder that was picked before keeps its key, so what the workspace keeps about it is found.
- 31333fe: Language servers in the code editor: `@statewalker/system.files/language-server` gives `createCodeEditor` completions, problems, the type under the pointer, help with a call's parameters, definitions, references, a new name and formatting from any server that speaks the Language Server Protocol, or from a fragment's own command (`commandTransport`).
- db53c49: `NewDocument` makes Excel workbooks (`.xlsx`) and PowerPoint presentations (`.pptx`) too, where a fragment gives a `DocumentEditor` that makes them. A `DocumentEditor`'s `edit` is optional: a type may be made and not changed.
- c77dda1: Menus have named groups, in one declared order, with titles and submenus.
  
  - `menuGroup({ menu, id, title, submenu, order })` (`@statewalker/core.sdk`) declares a group of a menu; an item names it in `group` and its place there in `order`. An id is a dotted path: "open.storage" is inside "open". A group no one declares comes after the others.
  - The workbench declares the groups of File, Edit and View; the explorer those of its "…" menu and its rows' context menu.
  - A menu item in the menu `commands` shows only in the list of every command (Ctrl+P). Refresh and Collapse All moved there from File and View; Settings moved from View to File.
  - `L10n.menuGroups` translates the titles (`menuGroups.<menu>.<id>`).
  - `PointMenuEntry` has `heading` and `items` (a submenu).
- 3568a7d: Any kind of storage is mounted in any folder, configured and connected again by the same commands.
  
  - `StorageTypes` (`@statewalker/system.files/api`): a fragment describes a kind of storage once, with the parameters its form asks for and the storage spec they make. Passwords go to the person's vault; the kind only gets their `vault:` references.
  - New commands `ListStorageTypes`, `MountStorage`, `ConfigureMount` and `Reconnect`. The first two forms open as a dialog unless values are given.
  - New files backend `memory`, on every host: files kept while the instance that holds them is awake.
  - `RuntimeApi.updateMount` also changes a mount's storage (`files`).
  - `ServerContext.reopen(spec)` opens a storage anew. `REOPEN_STORAGE` does so for one a page holds.
  - A dialog's inputs can be a choice (`select`) or a folder of the computer (`folder`), with a help line, and can be `required`. A form asked again says what was wrong (`problem`).
  - Unmounting a storage forgets its secrets in the vault.
- 8188b94: A large folder of a slow disk shows its names at once, and the sizes and dates when the disk has told them.
  
  - `ProjectFiles.entries(path)` lists a folder soon, a file's size and date left out where the storage takes long to tell them (`namesFirst`, `@statewalker/core.sdk/files`). The explorer shows it, then lists the folder whole.
  - A folder the browser holds gives its entries as they are known, and a page of a listing is answered after 5 s at the latest: a listing that took more than 30 s failed.
  - A file somebody asks for goes before the sizes of a listing.
- 8917071: The files panels show the names first, the rest as there is place for it (statewalker-platform#806).
  
  - `system.explorer`: sizes, dates, types and marks appear as the names leave place for them. File Info (`FileInfo`, in the context menu, in place of Properties) shows everything about a file over the files. File Properties stays in the View menu.
  - `system.files`: a status or a mark may be a `detail`: told where all there is to know of a file is, not in a list's row.
  - `core.sdk`, `core.host`: the change `SettingChanged`, published when a setting is set, for what keeps something made with it.
  - `core.shell.browser`: `useContextMenu` takes a third argument, to do an item in the page.
- a8e8031: `neverText` tells by a file's name that it holds no text (a picture, a film, an archive, a program), and the reader of any file as a document no longer opens such files.
- 0ac8fc1: `UNREADABLE` has one more reason, `no-text`: a document whose pages hold no text, such as a scanned PDF. `read-document` refuses it with that reason instead of an empty document.
- e47e504: A panel can follow the file worked in, and a fragment can follow the files a member moves.
  
  - `useWorkedFile()` (`@statewalker/core.shell.browser`): the file whose editor or viewer is the one worked in, as the Outline follows it.
  - `FileMoves` (`@statewalker/system.files/api`): a fragment that provides it on the workspace hears of each rename and move a member's command made, and acts as that member.
- 03f21ff: Markdown files open as rich text by default, where an application has it: the setting `system.files/markdown-editor` is now `org.statewalker.portable-text/editor` (`MARKDOWN_EDITOR_SETTING`). New entries `./code-help` (completions and problems for code inside a file) and `./diagrams` (who draws a diagram's text). The page's styles have special blocks and a cell's code.
- f0bbe19: The fragments of an application follow the same rules.
  
  - `offerUndo(ctx, said, command, args)` of `@statewalker/system.workbench/undo` tells a member what they removed, with a button that brings it back.
  - A fragment tells the search and the list of Ctrl+P about what it keeps that is no file with the adapter `Findable`; `FindThings` asks them all. Ctrl+P finds files too.
  - `missingModel`, `modelMoves` and `noModel` of `@statewalker/system.agents/no-model`, and the page's `MissingNote`, say in one way that no model answers, with the button that mends it. A declared error's data may hold `actions`, which its notification shows as buttons.
  - An action offered on files names the `group` of the menu it stands in: `FileAction.group` is required in TypeScript.
  - A dialog's main button says what it does: Create, Rename, Open as Project.
  - A key pressed right after a click acts on what was clicked.
  - New icons, among them `activity`, `folder-sync`, `gauge`, `package`, `plug` and `rocket`.
  - `serverInstance` of `@statewalker/core.host/testing` keeps the alarm a server part sets (`alarm()`).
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
- 78b2326: An Outline panel (View > Outline), on the right, for every editor: the headings, declarations, keys, rules or elements of the document worked in, as it is typed. It marks where the cursor is, and choosing an entry goes there.
  
  - `InstanceContext.outline(outline)` (`@statewalker/core.sdk/client`): an editor or a viewer gives the page its outline (`DocumentOutline`: entries, the active one, `go`). `headingEntries` nests a list of headings.
  - `createCodeEditor`'s `outline` option (`@statewalker/system.files/code-editor`) reads it from the text's syntax: Markdown, JavaScript, TypeScript, JSON, CSS, HTML and XML.
  - An editor opened in a tab behind another now gets its language's colours.
- 3a70700: Each page has its own tabs of files, and each tab its history. A link opens in the tab it is in (`context.open` of a client half's component, `openFile` of the shell), Ctrl+click in a new one; Back and Forward go through what a tab showed; an editor closes with the last tab that shows it. A file opens on the page that asked: a call carries its page (`CommandScope.page`), and `system.files/open` takes `focus: false`. A moved file stays in its tab and its editor.
- dbd1eea: `UNREADABLE` has one more reason, `recognizing`: a document whose text is being recognized in its pictures. `read-document` refuses it with that reason until the text is known.
- db53c49: A link to a file opens it at the section after its `#`: a heading, a page of a PDF, a slide, a sheet (`offers.pdf#page-3`). `openFile(uri, { place: { section } })` looks its place up; `system.files/open` takes a `section` and answers its `place`; `sectionIn(href)` of `./addresses` reads it from a link.
- 30320ac: What the second review of the kitchen sink application found. A view that the runtime brings to the front waits behind while a person writes, and takes the keys when that person's own call opened it. The phone's drawer closes with the view it was opened for. A command's `keywords` come with the menu items of its registry (`menus()`), are translated, and find it in the list of commands. Find Files marks the folders that hold a copy (`copy`), such as what a deployment made.
- b7e63d5: `set-natures` says what kind of project a project is, over what its files show: natures turned on, turned off, or left to the files again. It writes the project's manifest.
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
- 520a2d7: Agents and schedules ask data files in SQL.
  
  - `org.statewalker.sql-tables` has the command `databases`, which finds the databases of the projects with their tables and the data files in none, and gives agents a skill that says how a question is answered from data files. What `query` answered is drawn with its query, its files and its rows, in a chat and by a `view` block. A script that was granted `query` asks too, also by its schedule.
  - An agent finds collections, reports, their recipes and a chart's misspelled file, and a database follows the files that an agent moves: these commands called `find-files`, which agents may not run. `@statewalker/system.files/project-paths` (`projectPaths`) gives a command the files of all projects as its caller may see them.
  - In the agent's shell, `files` and `database` take paths, as `file` does.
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
- b41ed73: What the third review of the kitchen sink application found.
  
  - A kind of storage nobody can write in says so (`StorageType.readOnly`, `ProjectFiles.readOnly`). An editor's view with the datum `locked` lets nobody type, and the page tells why.
  - `InstanceContext.watch` hears every file under a folder when its URI ends with "/", and tells which file changed.
  - `openFile` has `ownTab`: the tab that has the file already, else a new one, for a place to work at (a problem, a failed test).
  - A language server made of a command checks a file again with `recheck`. Undo and Redo of a new name take the other files along, and a refused name is no longer said after the next one.
  - `plainLine` (`@statewalker/system.files/addresses`) gives a line of Markdown in the words its page shows.
  - "Move to…" in the File menu is called "Move This Application…".
- b9169a8: A deleted file goes to the trash of its storage and comes back with Undo, or from the new Trash view, for 30 days. `Delete` of `@statewalker/system.files` still asks first, and its question now offers "Delete" (to the trash), "Delete for Good" and "Cancel"; its answer names what went there in `trashed`. New commands: `DeleteForGood`, `ListTrash`, `RestoreFromTrash`, `EmptyTrash` and `ShowTrash`. `ProjectFiles` leaves the trash (`.statewalker-trash`) out of its listings. `@statewalker/system.workbench/undo` has `confirmed`, the question before something that can't come back; `ClearProviderKey` of `@statewalker/system.agents` asks it.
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
- 1034e1d: A view keeps its state when its tab goes behind another, and starts from it wherever it is drawn again.
  
  - The page keeps where every view is scrolled, with no work from its fragment, and puts it back: another tab, Back and Forward, a phone's tabs, a page loaded again, another page of the same member.
  - The runtime holds each state in a view object of the member's own (`viewStateId`), which no other member sees. It is told soon after a change, and at once when the view loses the focus, is hidden or closes. `ViewsApi` has `keepState`, `openStates` and `moveStates`; the workbench has the commands `keep-view-state` and `open-view-states`. At most 100 states and 1 MiB are kept for a member, 64 KiB for a state.
  - A client half keeps its own parts with `InstanceContext.state`, a React component with `useViewState` or `useInstanceState` (`@statewalker/core.shell.browser`).
  - Code editors keep their selection, their folds and what can be undone (`createCodeEditor`'s `state` option); the rich-text editor its cursor and its reading view; the PDF and Office viewers their page, zoom, turn, thumbnails and sheet; forms what is typed in them and not sent.

### Patch Changes

- 52b2457: What an agent writes with its own file tools or its shell is announced at once (#996).
  
  - Builds, open views and `system.files/read` see the new file at once. Before, a script that the assistant had just written was "no script" until something else marked the file changed.
  - Writes through `ProjectFiles.as(caller)` tell their changes as the caller's. Code that writes through it no longer calls `resource.changed()` itself: a second call would forget who wrote.
- f9644c8: Each application has an ID and a name. The host lists those a person may open (`GET /applications`), the page writes the ID into its address (`#app=<id>`) and opens from it, and a menu beside the brand switches between them, makes another and renames one.
- e0d9777: A click in the explorer shows at once, and waits for no storage.
  
  - The page marks the clicked row (or the next one, with the arrow keys) before the runtime confirms it, and the selection is no longer part of the rows: a click sends its selection alone.
  - A folder whose storage is slow to list shows "Loading…", or its entries as last read, and the rest of the explorer answers meanwhile.
  - A file of up to 128 KB comes with the answer to its opening: one call instead of three (`readsAhead`, `quickReads`, `@statewalker/core.sdk/files`).
  - Opening a file reads its text while its editor is found.
- 9206612: Every command has one category and its tags, from one list of words.
  
  - Seven categories in place of 28: Files, Notes, Assistant, Development, Sharing, Activity and Workspace.
  - A command that does something has one capability as its tag, `<subject>.<read|write|run|share|manage>`, with more detail or none (`git.write.branches`). One that only opens a view has its subject alone (`git`).
  - **Changed:** tags made by other rules have new names: `files.organize` is `files.write.organize`, `git.inspect` is `git.read`. `docs/reference/command-tags.md` lists them all.
  - `isCapability` and `CAPABILITY_ACTIONS` of `@statewalker/core.sdk` tell a capability from a tag for finding, for placing a view, or for the code (`agents.ask-first`).
  - The assistant is told the subjects of each category beside the number of its commands.
- 31cd7c7: A disk's folder that cannot be read is no longer reported as an empty one when everything under it is asked for (`list` with `recursive`): the storage answers with the error. So copying such a folder to another storage is refused instead of making an empty copy (it is still renamed, moved and deleted as the disk allows), and a synchronized folder never loses its files because the other one became unreadable. Folders below the one asked about that cannot be read are still left out.
- d051be3: The code editor takes a text from elsewhere with its own line ends: one with Windows line ends no longer adds a blank line of its own.
- 9e99dc2: Editor text is no longer lost silently (statewalker-root#906). `draftText` keeps typing not yet sent over a remote text, sending it at once. When a file changes elsewhere while an editor's typing is unsaved, autosave stops and the text, TypeScript, Markdown and rich-text (Portable Text) editors show a conflict with "Keep mine" and "Take theirs" (`editorConflict()` in `@statewalker/core.sdk/a2ui`).
- 4eb4072: A file panel shows its files as thumbnails: "Thumbnails" in its "…" menu. A client half draws small pictures of the files of a MIME type a browser has no image of with `renderer.thumbnail(mime, draw)`; `pageThumbnails` of `@statewalker/core.shell.browser` finds them.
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
- 377ed2e: Unsaved typing is no longer lost when its storage can't be opened as the runtime starts again (a locked vault with no page to unlock it, a storage that is away). It is kept until the file opens again: by itself once the storage is there, or when somebody opens the file.
  It goes with its file when that moves, and is dropped when the file is deleted (`ViewsApi.moveUnsaved`).
- 459adc1: Folders with thousands of files open in about a second, and clicks no longer wait for them.
  
  - A storage's listing goes in pages of up to 2 000 entries, and the folder is read once for all of them (`pagedList`, `@statewalker/core.sdk/files`).
  - A folder kept by the browser asks for its files' sizes and dates 64 at a time (`DirectoryFiles`, `@statewalker/core.host.browser`).
  - The explorer, its breadcrumb and the file panels list a folder again only after a change in it, not after any change in the workspace.
  - `Resource.memo` no longer keeps a promise that failed: a file read while its storage was away opens once the storage is back.
- 4be2752: A large upload no longer ends the server: files over 8 MB travel as bytes to the content route, one
  of more than 100 MB is refused by name while the others arrive, and the edge answers 413 to a body
  over 32 MB of JSON or 100 MB of bytes.
- d330079: A dialog can ask for a text of several lines.
  
  - An input of a command's dialog takes `type: "multiline"`, drawn as a text area.
  - The description of `read-document` names e-books, which `org.statewalker.web-pages` reads.
- b25ab29: The page has one bar of icons at its start for the views around the documents, one view at a time on each side, and a new place under the documents (`zone: "below"`). What an application's layout opens at the end and below starts closed. The tools of a document are in its own tab, those without room in a "…" menu. A file's tab has its name alone unless two are alike. Close Tab closes the view in front, and the code editor has a context menu (`EditorTool.context`). The page uses the application's accent as its one accent. A job that is done is told in the bell's list alone, unless its setting says else.
- 42c7c32: A file or a folder whose name holds `#`, `?` or `%` is the same file for every fragment: `Resource.uri`, `ResourceView.uri`, the change stream and a project's `uri` are addresses with these characters escaped, so each leads back to its file. Builds, git's status, versions of documents, wikis, the search, sites and TypeScript follow such files, and projects in such folders.
  
  `core.sdk`: `childUri` escapes the name (or path) it is given and `nameOf` gives the name as it is; new `pathIn` (the path of a URI in a folder), `uriPath` and `plainUri`. Code that cut a `uri` into a path by its length, or joined one with a path, uses `pathIn` and `childUri`.
- 07209f0: A setting may say what it lacks on this host (`SettingSpec.lacks`: a text and when it holds), and the settings show it under the setting: the search by meaning without a model (#1109). "Editor for {types}" names the editors in the interface language (#1112).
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
- Updated dependencies [27bc444]
- Updated dependencies [431fa2f]
- Updated dependencies [4bd9aa4]
- Updated dependencies [4bd9aa4]
- Updated dependencies [05f29ce]
- Updated dependencies [62d7171]
- Updated dependencies [5787f03]
- Updated dependencies [b050ada]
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
- Updated dependencies [c9b8dbc]
- Updated dependencies [88afe55]
- Updated dependencies [9e99dc2]
- Updated dependencies [a392c9d]
- Updated dependencies [fb0c1e0]
- Updated dependencies [ef524ae]
- Updated dependencies [27db73a]
- Updated dependencies [c290766]
- Updated dependencies [4eb4072]
- Updated dependencies [fabaffa]
- Updated dependencies [63f03d8]
- Updated dependencies [2644e21]
- Updated dependencies [aae07d5]
- Updated dependencies [f29a7e5]
- Updated dependencies [4ccd747]
- Updated dependencies [2dd2c9a]
- Updated dependencies [8531dbc]
- Updated dependencies [c9df45d]
- Updated dependencies [e6c6550]
- Updated dependencies [ac7dfa5]
- Updated dependencies [07cf1a6]
- Updated dependencies [6b517ba]
- Updated dependencies [a21c2b1]
- Updated dependencies [3a39de4]
- Updated dependencies [2d3f975]
- Updated dependencies [377ed2e]
- Updated dependencies [b5dad27]
- Updated dependencies [459adc1]
- Updated dependencies [297444f]
- Updated dependencies [8e05b9f]
- Updated dependencies [70cf1f6]
- Updated dependencies [c77dda1]
- Updated dependencies [a895ff7]
- Updated dependencies [3568a7d]
- Updated dependencies [de123af]
- Updated dependencies [44428c1]
- Updated dependencies [3a23980]
- Updated dependencies [d330079]
- Updated dependencies [020efa4]
- Updated dependencies [9996514]
- Updated dependencies [8188b94]
- Updated dependencies [8917071]
- Updated dependencies [03f21ff]
- Updated dependencies [2046585]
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
- Updated dependencies [7a4afd1]
- Updated dependencies [5290d7e]
- Updated dependencies [6342ebe]
- Updated dependencies [36505e5]
- Updated dependencies [2974a32]
- Updated dependencies [a4f8e7a]
- Updated dependencies [ea96f00]
- Updated dependencies [56dd0c8]
- Updated dependencies [6af4e94]
- Updated dependencies [447ada6]
- Updated dependencies [d0271e4]
- Updated dependencies [a4b5a59]
- Updated dependencies [a4b5a59]
- Updated dependencies [30320ac]
- Updated dependencies [5df17aa]
- Updated dependencies [5a414ad]
- Updated dependencies [f53d52a]
- Updated dependencies [b15a678]
- Updated dependencies [4e42a10]
- Updated dependencies [0322780]
- Updated dependencies [9b8d106]
- Updated dependencies [f9644c8]
- Updated dependencies [5962306]
- Updated dependencies [ded7ce3]
- Updated dependencies [80eb730]
- Updated dependencies [f9644c8]
- Updated dependencies [44428c1]
- Updated dependencies [b41ed73]
- Updated dependencies [297444f]
- Updated dependencies [e76cd4f]
- Updated dependencies [dfb2347]
- Updated dependencies [458e78a]
- Updated dependencies [b9169a8]
- Updated dependencies [52e8000]
- Updated dependencies [c807eae]
- Updated dependencies [06b3ece]
- Updated dependencies [42c7c32]
- Updated dependencies [3ffedd4]
- Updated dependencies [fd25a92]
- Updated dependencies [447d8b1]
- Updated dependencies [6b199ad]
- Updated dependencies [5afe9d9]
- Updated dependencies [1034e1d]
- Updated dependencies [89a7782]
- Updated dependencies [07209f0]
- Updated dependencies [07209f0]
- Updated dependencies [6b9901d]
- Updated dependencies [ff959f3]
- Updated dependencies [7f1f769]
  - @statewalker/core.sdk@0.1.0
  - @statewalker/system.workbench@0.1.0
  - @statewalker/system.l10n@0.1.0
