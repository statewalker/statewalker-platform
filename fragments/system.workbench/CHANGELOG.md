# @statewalker/system.workbench

## 0.1.0

### Minor Changes

- 73f0dc1: A tool's call is an agent's act, also when its MCP client holds the person's own token: `byAgent(scope)` tells it, through nested commands too. Where no policy (`AgentGate`) asks about agents' calls, an agent's `confirm: false` is not taken: the command asks the person, and when nobody is there to answer, it fails, changes nothing and says what to do next. Deleting for good asks for every agent, and so does replacing files by a copy or a move (`agentMay`).
- f9644c8: Each application has an ID and a name. The host lists those a person may open (`GET /applications`), the page writes the ID into its address (`#app=<id>`) and opens from it, and a menu beside the brand switches between them, makes another and renames one.
- 27bc444: Every command that removes something asks first, and still offers Undo after it where the thing can come back (#902). `confirmed` of `@statewalker/system.workbench/undo` takes `undo: true`, which says so in the question, and fails with `nobody-to-ask` where no page is there to ask on. The commands take `confirm: false` for a caller who asked already.
- 431fa2f: An application may arrange its page as an assistant's: `frame: "assistant"` puts a column of names at the start (what one starts with, the views, the lists of the layout's new zone `column`), one conversation in the middle, and what is opened from it beside it. A fragment adds a row to the top of the column with a menu item in `STARTBAR`. A client half says that another view lists its view (`listed`) and draws names alone in the column (`useInColumn`, `useListedInFront`). `branding.greeting` is what the page says before anything was said.
- 05f29ce: `CallStop`: a fragment ends a call of its command that an agent made, when the person stops the agent's turn. Without one, the call goes on to its end.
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
- 296702b: `@statewalker/system.files/cells` (`provideCells`, `cellsDrawer`, `isCell`) lets a preview draw the
  live cells another fragment runs, and `code-editor` exports `codeColours(id)`. The code editor's
  Save, Go to Line and folds are tools of the page, no longer a button under the text. The File menu
  starts with an editor's Save, and the View menu has groups for layout, pages, changes, zoom and cells.
- c91ec6a: The workbench knows the project each member works in: that of the file they last brought to the front, or the one they chose since in a view (`WorkbenchApi.projectOf`, `workOn`, and the change `ProjectChosen`). Views of one project follow it, those of a member who only reads too: the page tells its own view which file is in front. The kit has the icon `pin`.
  
  A notification with a `key` takes the place of the earlier one of that key, and `WorkbenchApi.withdraw` takes it back.
- f9644c8: The menu of a person's applications deletes one (to restore it later, or for good) and lets a member leave. `removeRuntime({ forGood: true })` deletes at once, `leaveRuntime` ends the caller's own access, and pages that show a deleted application are told.
- c807eae: A key typed for something else answers no question.
  
  - A dialog with `interrupts` (an agent asks) gives the keys to none of its buttons.
  - Cancel is the last button, and has the keys where the answer can't be undone.
  - A dialog that closes gives the keys back to what had them, and a view opened by a command takes them.
  - The approval of `system.files/write` shows the lines that change.
- 88afe55: `EditDocument` and `NewDocument` change and make files that are no text, for people, agents and MCP. The fragment that knows a format gives a `DocumentEditor` for it, on a file's bytes.
  
  A fragment tells what a call of its command would change with a `CallPreview`, and the approval of an agent's call shows it: a dialog may have `changes`, lines before and after.
- a392c9d: A toolbox, menus and shortcuts that follow the document worked in. They come with its editor and go with it; Undo and Redo stay in the Edit menu, greyed when there is nothing to undo.
  
  - `InstanceContext.tools(tools)` (`@statewalker/core.sdk/client`): an editor or a viewer gives the page its tools (`EditorTool`). A React component uses `useDocument` and `ToolControls` (`@statewalker/core.shell.browser`).
  - `createCodeEditor`'s `tools` and `more` options (`@statewalker/system.files/code-editor`): Undo, Redo, Find and Save, and an editor's own.
  - A key pressed in a document no longer runs the Edit menu's shortcut for the file selected in the explorer: Delete on a spreadsheet's cell asked to delete the file.
  - Icons `undo-2`, `redo-2`, `bold`, `italic` and `code`.
- fb0c1e0: A server may let people in without an invite (`AUTH_OPEN`): whoever opens its page presses Start, the browser makes a key, and the host gives it a name. Until a keeper trusts such a visitor in Settings > People, no code that people write or choose runs for them on the host. A fragment that loads only the code it ships declares `bindings: { loader: "own" }`, which runs for everybody
  
  Folders of the server's own machine open in applications of its keepers only. Anybody else's that were mounted before no longer open: make that person a keeper, or mount the folder in an application of a keeper and share it. On a server with `STATEWALKER_SCRIPTS=off`, tests, Astro sites and fragments of projects no longer run or build either, as scripts already did not.
- fabaffa: Files as a person meets them. A name that can't be used is asked again with its reason, and is selected without its extension (`DialogInput.select`). Delete says in plain words what goes, with the number of files in a folder. `copy-to`, `move-to` and `paste` ask once about the names a folder has already, go on after a failure and answer `failed` beside `done`; a file is replaced only by one that is there whole, and none of those moved replaces another one. A file that is no text says so, with Download, instead of opening in the text editor.
- aae07d5: First release of the platform's packages on npm (statewalker/statewalker-root#952): the core packages (`core.sdk`, `core.host` and its three hosts, `core.shell.browser`, `core.ui.view-shadcn`), the application builder for Node (`devkit.app.node`) and the `system.*` fragments, enough for an application to build and boot from npm.
- f29a7e5: A new server is set up on its page: its first visitor takes a name and a passkey and becomes its keeper (`AUTH_SETUP`, which `init` writes). Keepers see the people of the server in Settings > People, invite them, give a new link to somebody who lost their key, and block. `invite --keeper` names a keeper on a server that has people
- 6b517ba: Fragments contribute help.
  
  - `HelpSource` (`@statewalker/system.workbench/api`): any number of fragments provide it on the workspace, each giving pages, groups of the contents and terms with synonyms, translated by the fragment's own messages under `help.*`. An application shows them with the `system.help` fragment.
  - The menu bar's Help menu has a declared group, `help`.
  - A menu item's `page: "view"` passes the id of the view in front to its command, and its key works while typing.
  - The explorer contributes its pages. The icon `circle-help` is new.
  - A floating window that shows no file no longer takes the toolbox, the document's menus and the Outline from the document beside it.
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
- 44428c1: An application that runs in a browser tab moves to a server while it runs: File > Move to… stops it in the tab and opens it on the server, with its files, its search and its jobs half done. It goes on there when the browser is closed. The server's keeper says who may bring applications (`AUTH_ARRIVALS` in `settings.env`), and nobody may until then.
- 3a23980: Each tab has a menu that moves its view without dragging: to the left, the centre or the right, into a floating window, or back to where it would open by itself. It opens by its button, a right click or the keyboard, and the choice is remembered per view type in this browser.
- d330079: A dialog can ask for a text of several lines.
  
  - An input of a command's dialog takes `type: "multiline"`, drawn as a text area.
  - The description of `read-document` names e-books, which `org.statewalker.web-pages` reads.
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
- e4abce8: The page's sides fold away with a button and come back as wide as they were, and their tabs show icons. On a phone the views of the sides open in drawers, from a bar at the foot. A file's editor fills its tab. The setting `system.workbench/menu-bar` hides the menu bar behind one button.
- 3a70700: Each page has its own tabs of files, and each tab its history. A link opens in the tab it is in (`context.open` of a client half's component, `openFile` of the shell), Ctrl+click in a new one; Back and Forward go through what a tab showed; an editor closes with the last tab that shows it. A file opens on the page that asked: a call carries its page (`CommandScope.page`), and `system.files/open` takes `focus: false`. A moved file stays in its tab and its editor.
- b60b78b: Perspectives: an installed application brings its own places, and each person chooses between them.
  
  - A place takes views by the tags of the commands that open them (`takes`), and so does a group of the View menu. A view installed later finds its place by itself, and is marked as new.
  - A fragment's `application` may have `places`, a `title` and an `icon`. With two sets of places or more, the page has a switch; `ChoosePerspective` keeps the choice of each member.
  - `VIEW_TAGS`, `STANDARD_PLACES` and `VIEW_GROUPS` (`@statewalker/core.sdk`) are the broad tags, the usual places and the views read as tabs.
  - View has Choose a Perspective… and Reset Layout. Views that no place of the perspective names are under Other Views.
  - New fragments: `org.statewalker.household`, `org.statewalker.research`, `org.statewalker.development`.
- f0bbe19: An application groups its views in places.
  
  - `Application.places` names them, each with a title, an icon and the commands of its views; `describe()` tells them. The page shows one at a time: the open files stay, and each place comes back as it was left. Without `places` nothing changes.
  - Views that belong together (`tabs`) share one button and open as tabs.
  - S3 Storages, Fragments and Model Usage are pages of the settings, which Ctrl+P finds too; Two File Panes is in the File menu.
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
- 4e42a10: Showing a view that is already open behind another tab brings it to the front: from the menus, their keys, the status and activity bars, a notification's button, the explorer's context menu and the Jobs list. Only the page that asked moves, except for the commands that already brought their view forward on every page (opening an editor, a chat or a process view). `Workbench.focus(surfaceId, { user, page })` brings a view to the front on one page of one member, and `Workbench.focusOutput` does it for a command's output.
- f9644c8: A visitor who signs in with the passkey of a name they have already brings along the applications they made and those shared with them. Settings > You offers it, and the page names what was added.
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
- b9169a8: A deleted file goes to the trash of its storage and comes back with Undo, or from the new Trash view, for 30 days. `Delete` of `@statewalker/system.files` still asks first, and its question now offers "Delete" (to the trash), "Delete for Good" and "Cancel"; its answer names what went there in `trashed`. New commands: `DeleteForGood`, `ListTrash`, `RestoreFromTrash`, `EmptyTrash` and `ShowTrash`. `ProjectFiles` leaves the trash (`.statewalker-trash`) out of its listings. `@statewalker/system.workbench/undo` has `confirmed`, the question before something that can't come back; `ClearProviderKey` of `@statewalker/system.agents` asks it.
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

- 9206612: Every command has one category and its tags, from one list of words.
  
  - Seven categories in place of 28: Files, Notes, Assistant, Development, Sharing, Activity and Workspace.
  - A command that does something has one capability as its tag, `<subject>.<read|write|run|share|manage>`, with more detail or none (`git.write.branches`). One that only opens a view has its subject alone (`git`).
  - **Changed:** tags made by other rules have new names: `files.organize` is `files.write.organize`, `git.inspect` is `git.read`. `docs/reference/command-tags.md` lists them all.
  - `isCapability` and `CAPABILITY_ACTIONS` of `@statewalker/core.sdk` tell a capability from a tag for finding, for placing a view, or for the code (`agents.ask-first`).
  - The assistant is told the subjects of each category beside the number of its commands.
- c9b8dbc: Files and folders dragged from the computer onto the explorer or a file panel are uploaded there, and dragging a selected row takes the whole selection.
  
  - `core.shell.browser`: `useDrop` takes files of the computer with `onFiles`; `droppedFiles` reads a drop with its folders. A page refuses such files where no view takes them, so the browser no longer opens one in its place.
  - `system.files`: `Upload` takes files in folders (`photos/a.jpg`), empty `folders` and `onClash`. Uploading onto a name that is taken now asks whether to replace it, keep both or skip it, where it was written over before; without a page and without `onClash` it is refused (`unavailable`). `PlaceFiles` settles the names of files before they are sent.
  - A file whose name holds `#`, `?` or `%` opens, copies and moves under its whole name: `list`, the tree and the file commands give its address escaped.
- c290766: Fragments tell the explorer what they know about files, by providing `FileProgress`, `FileStatus`, `FileFields`, `FilePreview` and `FileActions` of `@statewalker/system.files/api`. The tree and the panels show a badge and a progress bar, File Properties shows everything, and the context menu adds the actions offered on the selection. The commands `system.files/info` and `system.files/actions-for` give the same to a page or an agent, as the caller. `useContextMenu` takes the items to ask for when its menu opens.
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
- 3a39de4: A page draws the views of fragments installed at run time, without having been built with them.
  
  - `appBuilder` has the option `installedClients`, off by default. With it, `buildWeb` writes the modules the page shares with installed client halves, and the page runs them for the runtime's owner. They run with the owner's session: see "Views of installed fragments" in `docs/reference/run-time-loading.md` before you turn it on.
  - `clientModules()` and `attach()` give an installed archive's client half as `archives/<id>/<hash>.js`, with its `hash`. The new public method `clientHalf(id, hash)` gives its code. `clientModules()` returns a promise inside a runtime.
  - An archive's client half bundles its libraries, except those in `PAGE_SPECIFIERS`. Build archives with a client half again.
  - A client half that does not run no longer stops the page: its views say why.
  - In a browser tab, the page can connect to a supervised runtime.
- 03f21ff: Markdown files open as rich text by default, where an application has it: the setting `system.files/markdown-editor` is now `org.statewalker.portable-text/editor` (`MARKDOWN_EDITOR_SETTING`). New entries `./code-help` (completions and problems for code inside a file) and `./diagrams` (who draws a diagram's text). The page's styles have special blocks and a cell's code.
- b25ab29: The page has one bar of icons at its start for the views around the documents, one view at a time on each side, and a new place under the documents (`zone: "below"`). What an application's layout opens at the end and below starts closed. The tools of a document are in its own tab, those without room in a "…" menu. A file's tab has its name alone unless two are alike. Close Tab closes the view in front, and the code editor has a context menu (`EditorTool.context`). The page uses the application's accent as its one accent. A job that is done is told in the bell's list alone, unless its setting says else.
- 47bf645: When a person opens a file, the Outline comes forward beside it with the document's structure. It stays away once they close it or fold its side, until they show it again; it covers no panel in use and never the document. Beside the titles it has a section of page thumbnails for PDF files, Word documents and presentations: an editor or a viewer gives them as `pages` of `DocumentOutline` (`@statewalker/core.sdk/client`), and each is drawn when it comes in sight. The strip of thumbnails in the slides' viewer is off until its button is pressed.
- 2974a32: What a command answers can be shown in a view, not only the views commands open.
  
  - `resultView(Command, { components, load })` contributes how a command's answer is drawn. A command run with a target that opens no view shows its answer there, with that view or, without one, as a plain table.
  - `ViewsApi.show({ command, args, result, caller }, target)` shows an answer kept from before without running the command again. It is new and optional.
  - An answer over 256 KiB is not drawn: a line says so.
  - The shell exports `Slot` and `useInSlot`, for a client component that places a view's slots itself.
  - `AgentEvent.tool` says which tool's call or answer an event is (its id, or the approval it waited on, and its name), beside the text.
- a4f8e7a: What the agents' review of the kitchen sink found, mended. Undo keeps one's own words while others write in the page; Escape leaves a table's cells, and a closed dialog gives the keys back; a server that runs no scripts says so in the page, the schedule and the deployment; notices of processes say how a run ended (`JobInfo.outcome`) and go once their request is over; members who only read are asked in dialogs too, and tick no tasks; a chart follows its table; a live cell says that it can't ask the network; the view of deployments has the visitors' address to open and copy.
- 30320ac: What the second review of the kitchen sink application found. A view that the runtime brings to the front waits behind while a person writes, and takes the keys when that person's own call opened it. The phone's drawer closes with the view it was opened for. A command's `keywords` come with the menu items of its registry (`menus()`), are translated, and find it in the list of commands. Find Files marks the folders that hold a copy (`copy`), such as what a deployment made.
- 07209f0: A setting may say what it lacks on this host (`SettingSpec.lacks`: a text and when it holds), and the settings show it under the setting: the search by meaning without a model (#1109). "Editor for {types}" names the editors in the interface language (#1112).
- 07209f0: A settings group may say that its settings count for everyone though the owner keeps them (`everyone: true`), and its page no longer calls them "Your own settings": the agents' model (#1113).
- Updated dependencies [e22d5d6]
- Updated dependencies [05f29ce]
- Updated dependencies [7215222]
- Updated dependencies [73f0dc1]
- Updated dependencies [2eaa9b2]
- Updated dependencies [0e19564]
- Updated dependencies [3c1419c]
- Updated dependencies [6f04cf7]
- Updated dependencies [44428c1]
- Updated dependencies [431fa2f]
- Updated dependencies [4bd9aa4]
- Updated dependencies [4bd9aa4]
- Updated dependencies [62d7171]
- Updated dependencies [5787f03]
- Updated dependencies [b050ada]
- Updated dependencies [e0d9777]
- Updated dependencies [406e42d]
- Updated dependencies [79d4a8a]
- Updated dependencies [e20ed3f]
- Updated dependencies [b62e99d]
- Updated dependencies [9206612]
- Updated dependencies [da76325]
- Updated dependencies [e4fc714]
- Updated dependencies [d9eca5b]
- Updated dependencies [c9b8dbc]
- Updated dependencies [9e99dc2]
- Updated dependencies [a392c9d]
- Updated dependencies [fb0c1e0]
- Updated dependencies [ef524ae]
- Updated dependencies [27db73a]
- Updated dependencies [4eb4072]
- Updated dependencies [63f03d8]
- Updated dependencies [2644e21]
- Updated dependencies [aae07d5]
- Updated dependencies [f29a7e5]
- Updated dependencies [4ccd747]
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
- Updated dependencies [020efa4]
- Updated dependencies [9996514]
- Updated dependencies [8188b94]
- Updated dependencies [8917071]
- Updated dependencies [2046585]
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
- Updated dependencies [0322780]
- Updated dependencies [9b8d106]
- Updated dependencies [f9644c8]
- Updated dependencies [5962306]
- Updated dependencies [ded7ce3]
- Updated dependencies [80eb730]
- Updated dependencies [f9644c8]
- Updated dependencies [b41ed73]
- Updated dependencies [297444f]
- Updated dependencies [e76cd4f]
- Updated dependencies [dfb2347]
- Updated dependencies [458e78a]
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
  - @statewalker/system.l10n@0.1.0
