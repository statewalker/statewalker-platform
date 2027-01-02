# @statewalker/core.sdk

## 0.1.0

### Minor Changes

- e22d5d6: Access lists and path rules hold people's keys, not their names.
  
  - A session token carries the public key its user signed in with, as `key:<public key>` beside their teams (`principalOf`, `@statewalker/core.sdk/access/sign-in`).
  - `share`, `Members.set` and `setRules` look a name up and keep its key. `Members.list` still gives names. A name nobody has is refused with a 404; the Team view says to send an invite link first.
  - **Breaking:** for someone who signed in with a key, an access list entry with their user name gives nothing, and a path rule with it only narrows. On a deployment that moves from the development login to invite links, share each runtime again after people have joined.
  - When a name gets a new key, its own runtimes stay with it. What others shared with it has to be shared again.
  - `setRules` returns a promise inside a runtime.
- 05f29ce: An agent can be held to reading: `onlyReading(token)` (`@statewalker/core.sdk/access/tokens`) narrows a token so that nothing is written with it, by a command, the agent's file tools and shell, or the jobs it starts, whatever its user may do. `agentOf(principal().agent).reads` says so. A conversation whose agent only reads has a harness workspace of its own, so another conversation of the same member that writes meanwhile gives it nothing.
- 7215222: An agent can be held to chosen files: `withinFiles(token, files)` (`@statewalker/core.sdk/access/tokens`) narrows a token so that every other file is hidden from it, in commands, searches, the agent's file tools and shell, and the jobs it starts. `principal().agent` then also names the files; `agentOf` (`@statewalker/core.sdk/access`) gives the agent's name, and `heldToPart` says whether an agent is held to a part of a folder only, and `notHeldToPart(scope, projects)` leaves those projects out, for what runs the whole folder as the runtime's own work (`holdsAll` is the same of a list of masks). What a build wrote in the folder is files as others: who holds an agent to a part leaves the output folder out, as the chat does. `WITHOUT_COLLECTIONS` leaves out the files that say what an agent is held to, and makes no part of a folder. Two conversations of one member that run at once keep each its own files. A scope made for a narrowed caller within another's (`withCaller`) says who that one is, and changes mounts as that one. A held agent sees the jobs it started under the same files, and no others.
- 73f0dc1: A tool's call is an agent's act, also when its MCP client holds the person's own token: `byAgent(scope)` tells it, through nested commands too. Where no policy (`AgentGate`) asks about agents' calls, an agent's `confirm: false` is not taken: the command asks the person, and when nobody is there to answer, it fails, changes nothing and says what to do next. Deleting for good asks for every agent, and so does replacing files by a copy or a move (`agentMay`).
- 2eaa9b2: An outside agent carries out more by itself. `AgentGateApi` takes `instructions`: what an MCP client is told with `server/discover` (addresses, approvals, the agent plugins' instructions). The questions of the files commands (Delete, a name) are asked in band when the call's client answers that way, instead of failing without a page. `.csv` and `.tsv` files have their media type.
- 0e19564: `AccessApi.of` takes `defaults: false`: what a caller may do by the owner's rules alone, for the fragment whose default rule hides something and that tells a part of it by its own commands.
- 3c1419c: The fragment declaration API as amended on 2026-12-21 (statewalker-root#1018, ADR fragment-declaration-api), beside the forms already there:
  - `declare(ID)` gives a fragment's local keys (`k("greet")`); `./schema` holds the plain-JSON `s.*` builders (JSON Schema 2020-12 that is also a Standard Schema, `Infer`, `s.json<T>`), and `s.from(schema, toJsonSchema)` or `declare(ID, { toJsonSchema })` takes a Valibot or zod 4 schema. core.sdk depends on no schema library.
  - `forward(...names)` builds the adapter to the fragment's own server part, checked by `ServerOf<Api>` (frozen, no `then`); `withServer(runtime, server, { version })` pairs halves built alone; `contributes` may be an array, read by `declaredContributions`; settings declared inline (`settings: {…}`), read with `ctx.setting<T>(key)` (the key is not yet checked against the declaration); `version` is optional (the package's).
  - Transparent commands: `via(Adapter, "method")` declares a command that only forwards; `failed(code, data)` and `isFailed` carry a declared error across RPC; `ctx.command(Token)`, `ctx.commands(api)`, `callOf`, `commandsOf`, `isFail` and `.settle()` call commands as typed functions.
  - `instancesOf<S>(ctx)` reaches a server part's own keyed instances, typed.
- 6f04cf7: The core packages' names and boundaries before the first publish (statewalker/statewalker-root#952, ADR package-names-and-boundaries; after #948). `core.sdk` is what fragments are written against: it was `core.kernel`, and now also holds access (`./access`, `./access/tokens`, `./access/peer`) and the registry of files backends (`./files`). `core.host` is what every host shares: it was `core.app-runtime`, with the one HTTP entry as `./edge`. `core.shell.browser` is the page: `core.page.browser` (now `./connection` and `./vault`) and `core.workbench.view-shadcn` in one package. None of the old names was published.
- 44428c1: A runtime says what it is made of (`parts`: its objects, keyed instances, Workflow instances, versions, storages and size), and a host whether it can take it (`canTake`: yes, or every reason why not). A host entry names its free space with `registerHostRoom`.
- 431fa2f: An application may arrange its page as an assistant's: `frame: "assistant"` puts a column of names at the start (what one starts with, the views, the lists of the layout's new zone `column`), one conversation in the middle, and what is opened from it beside it. A fragment adds a row to the top of the column with a menu item in `STARTBAR`. A client half says that another view lists its view (`listed`) and draws names alone in the column (`useInColumn`, `useListedInFront`). `branding.greeting` is what the page says before anything was said.
- 4bd9aa4: A fragment's server methods can ask how their caller stands on the host: `ctx.standing()` is `"keeper"`, `"person"` or `"visitor"`, for what all users of a host share. The page's shell has `useSeen` (is an element on the screen?) and `fragmentAddresses` (the address at which a fragment answers the page's requests), and the icons `map` and `map-pin` are new.
- 4bd9aa4: Every host has a store for files too big for a fragment's instance (R2, or workerd's and CellB's own): a fragment that declares `bindings: { bigFiles: true }` reaches its files as `ctx.bigFiles` and `this.env.bigFiles`. `@statewalker/core.sdk/big-files` has a Workflow that downloads a file of the web into it, part by part, and goes on after a broken connection or a restart.
  
  A job whose step fails at once and is tried again hears before each try that it was cancelled, not only once the tries are used up.
- 62d7171: A text shows views: a `view` block of a Markdown text names a command and its arguments, and `![Plan](plan.pdf)` names a file. What they give is drawn in the text's place for it.
  
  - A slot may name its own call (`ViewSlot.call`), which `ViewsApi.fill` runs as the member whose page draws it. The page names the slot alone, never what is run. Only commands with `access: "read"` that declare `embed` run.
  - A command declared `embed: "at-once"` runs as the text is drawn; one declared `embed: "once-asked"` waits until the reader chooses *Show*.
  - `system.files/show-file` shows a file to read: with the view a fragment provides for it (`Inline`, a new well-known view, "inline"), else its viewer, else its name.
  - The calls of a text are found on the runtime by `@statewalker/system.files/embedded-calls` (`slotsIn`), on the page by `@statewalker/system.files/embeds` (`callIn`, `fileIn`, `slotOf`).
  - A client half draws a slot in an element of its own with `InstanceContext.embed`; a React component with the shell's `Embed`.
- 5787f03: `chartNumbers`, which reads a chart's column of numbers as `A2UIChart` does, is exported.
- b050ada: Views draw charts: `chart(id, bind("/costs"))` of `@statewalker/core.sdk/a2ui` draws rows as bars, lines, areas or dots, with the same rows as a table.
  
  - `chartData(spec)` gives what a `ChartSpec` draws, or why nothing can be drawn.
  - The page's component is `Chart`, in the colours `--chart-1` to `--chart-8` of `styles.css`. Observable Plot is loaded with the first chart.
  - `@statewalker/system.files/csv` reads a CSV text into rows (`parseCsv`, `decodeText`).
  - `@statewalker/core.ui.view-shadcn` has the icon `chart-column`.
- e0d9777: A click in the explorer shows at once, and waits for no storage.
  
  - The page marks the clicked row (or the next one, with the arrow keys) before the runtime confirms it, and the selection is no longer part of the rows: a click sends its selection alone.
  - A folder whose storage is slow to list shows "Loading…", or its entries as last read, and the rest of the explorer answers meanwhile.
  - A file of up to 128 KB comes with the answer to its opening: one call instead of three (`readsAhead`, `quickReads`, `@statewalker/core.sdk/files`).
  - Opening a file reads its text while its editor is found.
- 79d4a8a: An application ships with installing on (statewalker-root#966), as the Code studio now does.
  
  - On a server where loaded code is not kept apart (CellB on Node or Bun), nothing is installed until its operator sets `STATEWALKER_INSTALLS=on`. `Fragments.installs` is `on`, `off` or `none`, no longer a boolean.
  - The Fragments view says when an install brings views that run in the owner's page, where the application allows them, and a development build that has them for the first time needs the owner's consent.
  - A runtime made before its application had `runtimeSupervisor` keeps what it stored.
  - Of two development builds made in a row, the last one runs, also when the first was still to start.
  - A share, a rule or any other change made while an install waits for its code stays: starting the code took it back before.
  - A build that does not load, made after others that still waited, leaves what ran before them.
  - `buildRuntimeRelease` leaves out the server parts of the catalog's fragments: 3 MB instead of 25 MB for the Code studio. `runtimeRelease.servers` writes the modules that installed server parts get. `serve(app, "workerd")` serves an application's page with workerd.
- e20ed3f: A tool of an editor can have a color as its value (`{ type: "color", is, set }`): a well in the toolbox and at the selection, and a well with a field to type the color in the Properties panel. New icons: `mouse-pointer`, `circle`, `slash`, `type`, `shapes`, `pause`, `step-over`.
- b62e99d: A command may carry labels, all optional: `description`, `categories`, `tags` (groups in a dot hierarchy, `files.organize`) and `keywords`. `declare(ID).command`, `commandToken`, `command(...)` and the registry's `Command` have them; `labelsOf`, `isTag`, `isUnderTag` and `commandCard` read them; `registry.commandsFor(principal)` lists the commands a principal may ask for, and `registry.revision` grows when a command is added. An MCP client gets a command's `description`, its title when it has none.
- 9206612: Every command has one category and its tags, from one list of words.
  
  - Seven categories in place of 28: Files, Notes, Assistant, Development, Sharing, Activity and Workspace.
  - A command that does something has one capability as its tag, `<subject>.<read|write|run|share|manage>`, with more detail or none (`git.write.branches`). One that only opens a view has its subject alone (`git`).
  - **Changed:** tags made by other rules have new names: `files.organize` is `files.write.organize`, `git.inspect` is `git.read`. `docs/reference/command-tags.md` lists them all.
  - `isCapability` and `CAPABILITY_ACTIONS` of `@statewalker/core.sdk` tell a capability from a tag for finding, for placing a view, or for the code (`agents.ask-first`).
  - The assistant is told the subjects of each category beside the number of its commands.
- da76325: Commands that come and go while a runtime runs, and commands of one user.
  
  - `Registry.addCommand` returns a function that takes the command out again.
  - `Command.only` names the one user a command is for. `Registry.commands(user)` and `commandsFor(principal)` list it for that user alone; `commands()` without a user leaves it out. Its `run` has to refuse anyone else.
- e4fc714: A project whose manifest is not a JSON object says so: `ProjectData.damaged`. Until now it looked like one with an empty manifest, so what it sets seemed to be unset.
- d9eca5b: A fragment declares its answer to its Durable Object classes' calls back as data, `answer: (op, args) => …` in `defineFragment` (statewalker-root#1019, ADR fragment-declaration-api: side effects become declarations); the host is handed it when the fragment contributes. `f.answer(handler)` in `contributes` still works.
- a392c9d: A toolbox, menus and shortcuts that follow the document worked in. They come with its editor and go with it; Undo and Redo stay in the Edit menu, greyed when there is nothing to undo.
  
  - `InstanceContext.tools(tools)` (`@statewalker/core.sdk/client`): an editor or a viewer gives the page its tools (`EditorTool`). A React component uses `useDocument` and `ToolControls` (`@statewalker/core.shell.browser`).
  - `createCodeEditor`'s `tools` and `more` options (`@statewalker/system.files/code-editor`): Undo, Redo, Find and Save, and an editor's own.
  - A key pressed in a document no longer runs the Edit menu's shortcut for the file selected in the explorer: Delete on a spreadsheet's cell asked to delete the file.
  - Icons `undo-2`, `redo-2`, `bold`, `italic` and `code`.
- fb0c1e0: A server may let people in without an invite (`AUTH_OPEN`): whoever opens its page presses Start, the browser makes a key, and the host gives it a name. Until a keeper trusts such a visitor in Settings > People, no code that people write or choose runs for them on the host. A fragment that loads only the code it ships declares `bindings: { loader: "own" }`, which runs for everybody
  
  Folders of the server's own machine open in applications of its keepers only. Anybody else's that were mounted before no longer open: make that person a keeper, or mount the folder in an application of a keeper and share it. On a server with `STATEWALKER_SCRIPTS=off`, tests, Astro sites and fragments of projects no longer run or build either, as scripts already did not.
- ef524ae: A fragment that declares the Worker Loader runs the Durable Object classes of the code it loads: `ctx.facets` starts each in a facet of the fragment's instance, with a SQLite storage of its own, and the loaded Worker's `getDurableObjectClass(name, { props })` gives the class. A facet is erased with its instance. `fragmentConfig(url, { archive: false })` leaves out the run on the built archive, whose instance has no facets (statewalker-platform#381).
- 27db73a: A command that fails says why.
  
  - `core.sdk`: `StorageError` is a storage's refusal in words for the person; the runtime's code `storage-refused` carries it. The adapter `FailedCommands` has the commands a member ran that failed lately, which the Problems view lists.
  - `core.host`: an unexpected error (`internal`) names its command and a reference to the log, and tells a person who administers the runtime its first line, without paths, credentials and keys.
  - `core.host.browser`: `DirectoryFiles` says so when the browser forbids a write in a `.git` of a picked folder; its `mkdir` made nothing and told nothing.
- 4eb4072: A file panel shows its files as thumbnails: "Thumbnails" in its "…" menu. A client half draws small pictures of the files of a MIME type a browser has no image of with `renderer.thumbnail(mime, draw)`; `pageThumbnails` of `@statewalker/core.shell.browser` finds them.
- 63f03d8: A fragment shows something in a slot of other fragments' views: `filling(Command, { slot, args })`, as it adds an item to another's menu.
  
  - `args` gives the command's arguments for one view, from its params, or `undefined` for nothing there. It is asked each time the view loads.
  - Each filling is a slot of its own, so the rules of a text's calls hold: only commands with `access: "read"` that declare `embed` run, as the member who reads, and never inside themselves.
  - `BELOW_FILE` (`@statewalker/system.files/api`) is the slot under a file in its editor. An editor of your own offers it with `slots: { [BELOW_FILE]: { many: true } }` and `slot("below", BELOW_FILE)`.
  - A command shown in a text may declare `embedIn`, the name of its argument that takes the address of the file the text is in where the text leaves it out.
- 2644e21: The page has a dialog to find one thing by typing. Ctrl+P (Cmd+P) lists the commands of the menu bar with their keys (View > Find a Command…), and a client half shows its own list with `openPicker`. A page item (`renderer.pageItems`) takes a `key`, which works while typing too, unless the editor typed in uses it itself. `recentFiles()` answers the files last opened on the page. The kit's `CommandDialog` takes `shouldFilter`.
- aae07d5: First release of the platform's packages on npm (statewalker/statewalker-root#952): the core packages (`core.sdk`, `core.host` and its three hosts, `core.shell.browser`, `core.ui.view-shadcn`), the application builder for Node (`devkit.app.node`) and the `system.*` fragments, enough for an application to build and boot from npm.
- f29a7e5: A new server is set up on its page: its first visitor takes a name and a passkey and becomes its keeper (`AUTH_SETUP`, which `init` writes). Keepers see the people of the server in Settings > People, invite them, give a new link to somebody who lost their key, and block. `invite --keeper` names a keeper on a server that has people
- 4ccd747: A document marks what a search found in it. A `DocumentPlace` may have `found`: the pattern, and the text shown around the match. `core.sdk/client` has what an editor needs to mark it without changing its document (`FoundMarks`, `foundIn`, `foundInParts`, `nearestFound`, `untilMovedOn`, `movedOn`), and the page the two colours. A file opened from a view beside the files keeps the editor chosen in its tab.
- 8531dbc: `@statewalker/core.sdk/archive`: what a fragment's archive holds and the recipe that makes it, whatever bundles its modules. The devkit's `buildFragmentArchive` and the platform's own builder, `org.statewalker.build-fragment`, both follow it (statewalker-root#1102).
- c9df45d: The fragment declaration API beside the old one (statewalker-root#1004, ADR fragment-declaration-api): `commandToken(id, { title, input, output, errors, … })` takes plain JSON Schema or Standard JSON Schema objects (Valibot, zod 4, TypeBox, ArkType), converted once to plain JSON Schema 2020-12 (a refinement or a transform throws), its handler's types inferred; `command(Token, run, { title?, menu? })` with its menu items; `adapter(Token, factory)` created for each caller, reached as `ctx.get(Token)` (the caller crosses fragments; `workspace.require` acts as the runtime); `Ctx` (`get`, `t`) for handlers, views' `load` and actions; `viewType({ title, icon, on })`, `changeToken`, `changed` and `reloadOn`; `fail(Token, code, data)` and `CommandFailure`; `defineServer(methods, { workflows })` and `workflow(fn)`, the fragment's `bindings.workflows` derived from them; `contractProblems` for contract tests; the runtime token `Texts`. `validate(schema, value)` runs `@cfworker/json-schema` and answers problems `{ at, message }` in place of the hand-written subset's lines; `JsonSchema` takes any keyword. The old forms (`commandToken<A, R>` without a title, `command(token, run, title)`, `f.server` and `f.for` in `contributes`, hand-written `bindings.workflows`) stay, deprecated.
- e6c6550: Fragment archives have stable file names and a manifest of version 1 (statewalker-root#1138).
  
  - `fragment.json` says what the fragment requires, its commands with their access levels, its permissions, hosts, data version and source commit, and the SHA-256 of each file. Its schema is `@statewalker/core.sdk/fragment.schema.json`. The author's fields are in `package.json`, under `statewalker`.
  - An archive carries the styles of its client half, `client.css`, which the page applies in that fragment's views alone. `@statewalker/core.ui.view-shadcn` exports the Tailwind theme as `./theme.css`.
  - A host provides the core packages and the `/api` of the `system.*` fragments; an archive carries every other fragment's `/api` that it uses.
  - `buildFragmentArchive` has the option `release`, and `checkFragmentRelease` builds a release again and compares. `buildFragmentArchive` returns `FragmentManifest`; `archiveHalf` and `archiveManifest` are replaced by `archiveFile` and `fragmentManifest`.
  - Stores still take and run archives of the earlier form.
- ac7dfa5: Fragments installed from git repositories (statewalker-root#966). `core.sdk` has the `Fragments` adapter (`platform`, `installs`, `list`, `install`, `leaving`, `remove`, `block`): what a runtime runs, and one change of it, made with the owner's own token. Each installed fragment keeps where it came from and the version before its last update. `core.sdk/archive` has the version ranges and `resolveReleases`, which chooses the versions that fit together. Development builds of a repository the owner agreed to replace each other without asking, as long as they ask the host for nothing more. An application can be installed into a workspace: a fragment whose definition has `application` (the views it opens, its defaults for other fragments' settings) and whose manifest names its fragments. What came along with a fragment leaves with the last one that needs it. The runtime supervisor starts new code that a view's action asked for once no action runs.
- 07cf1a6: A version of a git repository opens as a read-only folder beside the repository's own.
  
  - `org.statewalker.git/open-version` mounts a commit, a branch or a tag next to the project (`doc-ab34eh1` beside `doc`), read from git's objects without a copy; `close-version` takes it away, and one unused for a day goes by itself. An opened commit in the Git panel has the button, and its history lists older commits on request.
  - A mount may show folders of other mounts (`shows`): read-only, readable by those who may read these folders, in no profile and no export. `workspace.storages()` lists the mounts without them.
  - A kind of storage may serve its files itself (`StorageType.open`).
- 6b517ba: Fragments contribute help.
  
  - `HelpSource` (`@statewalker/system.workbench/api`): any number of fragments provide it on the workspace, each giving pages, groups of the contents and terms with synonyms, translated by the fragment's own messages under `help.*`. An application shows them with the `system.help` fragment.
  - The menu bar's Help menu has a declared group, `help`.
  - A menu item's `page: "view"` passes the id of the view in front to its command, and its key works while typing.
  - The explorer contributes its pages. The icon `circle-help` is new.
  - A floating window that shows no file no longer takes the toolbox, the document's menus and the Outline from the document beside it.
- a21c2b1: The hub's view tabs and typed changes (statewalker-root#1007, ADR fragment-declaration-api, points 5 and 12). `ViewType` carries `title`, `icon` and `on`; the hub sends each surface its type's title (as its `load` translated it) and icon in its data model at `/surface` (`SurfaceTab`), and the page names a tab no client half describes from it, so an A2UI-only fragment needs no client half. Typed changes go out on the workspace (`Workspace.publish`, `onPublish`), from an adapter's `publish` or a server part's `ctx.emit(changed(Token, payload))`; the runtime holds one subscription per workspace and the hub reloads each open object whose type declares the change once per turn, however many came (`RuntimeViews.changed`). `reloadOn` is deprecated.
- 3a39de4: A page draws the views of fragments installed at run time, without having been built with them.
  
  - `appBuilder` has the option `installedClients`, off by default. With it, `buildWeb` writes the modules the page shares with installed client halves, and the page runs them for the runtime's owner. They run with the owner's session: see "Views of installed fragments" in `docs/reference/run-time-loading.md` before you turn it on.
  - `clientModules()` and `attach()` give an installed archive's client half as `archives/<id>/<hash>.js`, with its `hash`. The new public method `clientHalf(id, hash)` gives its code. `clientModules()` returns a promise inside a runtime.
  - An archive's client half bundles its libraries, except those in `PAGE_SPECIFIERS`. Build archives with a client half again.
  - A client half that does not run no longer stops the page: its views say why.
  - In a browser tab, the page can connect to a supervised runtime.
- 2d3f975: A job may name the files and folders it works on: `ctx.jobs.start(Flow, { title, params, resources })`. The explorer shows its progress on them, through the jobs fragment. Whoever may read a file sees that something works on it; the job's title and the button that opens it are for those who see the job.
- b5dad27: Keyed fragment instances (statewalker-root#954): a fragment reaches further instances of itself, `<app runtime>/<fragment id>:<key>`, from its runtime half (`f.instance(key).server`) and its server methods (`ctx.instances`: `main`, `get`, `keys`, `delete`; `ctx.key`). Each keeps its own storage and alarm; the main instance registers every key, and its purge, the runtime's removal, export and import walk them. `ServerContext.instances` is new and required, so a hand-made context in a test needs it.
- 459adc1: Folders with thousands of files open in about a second, and clicks no longer wait for them.
  
  - A storage's listing goes in pages of up to 2 000 entries, and the folder is read once for all of them (`pagedList`, `@statewalker/core.sdk/files`).
  - A folder kept by the browser asks for its files' sizes and dates 64 at a time (`DirectoryFiles`, `@statewalker/core.host.browser`).
  - The explorer, its breadcrumb and the file panels list a folder again only after a change in it, not after any change in the workspace.
  - `Resource.memo` no longer keeps a promise that failed: a file read while its storage was away opens once the storage is back.
- 297444f: A person can use several devices, each with its own key. Settings > You lists them, removes one, and links another with a QR code and six digits compared on both.
- 70cf1f6: `Members` (`runtime/members`): the app runtime's access list for fragments, read by its members, changed by an admin's own token as the runtime's `share` is, and heard when it changes or a member's page connects or leaves. Taking access back (`share` with null, `revoke`) now also ends the view connections it had let in, as it did the events connections. The kit has the icon `users`.
  
  A changed role reaches the pages that member already has open: their connection ends and the page connects again under the new level. A page whose token has only expired is no longer closed when someone else is removed.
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
- de123af: `MountDeclaration.ofRuntime`: a mount whose files a fragment of the runtime keeps (a deployment) is the runtime's own: in its export, not in the owner's profile, whatever its backend. Only the runtime's own work mounts one.
  
  `Access.hides(uri, folder)`: a rule that hides `uri` from someone does not count where another rule hides all of `folder` from them.
- 020efa4: A member can leave a workspace from View > Team, and Settings > You says who this browser signs in as and signs it out.
  
  - `Members.leave` (`@statewalker/core.sdk`): a member gives up their own access. Refused to the owner, to an agent, and to somebody who is here through a team.
  - Signing out deletes this browser's key, the only one that opens the name: it asks first.
  - A page whose person has no access any more says so, and offers their own workspace. Before, it said that the server was not answering, and kept trying.
  - The local server (`pnpm serve`) closes a page's connections when the runtime ends them, as the deployed host does.
- 9996514: An application's brand may start from a named style: `branding: { title, style: "mono" }`, one of `paper`, `mono`, `ember` and `aurora`, each with its colours for light and dark, its fonts and its shapes. The brand's own accent, tokens, fonts and the new `shape` win over it. The page's bars draw their content in the bars' own colours, so they may be dark beside white documents. The build copies the style's fonts, and the node page server serves `.woff2` with its type. New utilities: `rounded-control`, `rounded-row`, `rounded-message`, `bg-message`.
- 8188b94: A large folder of a slow disk shows its names at once, and the sizes and dates when the disk has told them.
  
  - `ProjectFiles.entries(path)` lists a folder soon, a file's size and date left out where the storage takes long to tell them (`namesFirst`, `@statewalker/core.sdk/files`). The explorer shows it, then lists the folder whole.
  - A folder the browser holds gives its entries as they are known, and a page of a listing is answered after 5 s at the latest: a listing that took more than 30 s failed.
  - A file somebody asks for goes before the sizes of a listing.
- 8917071: The files panels show the names first, the rest as there is place for it (statewalker-platform#806).
  
  - `system.explorer`: sizes, dates, types and marks appear as the names leave place for them. File Info (`FileInfo`, in the context menu, in place of Properties) shows everything about a file over the files. File Properties stays in the View menu.
  - `system.files`: a status or a mark may be a `detail`: told where all there is to know of a file is, not in a list's row.
  - `core.sdk`, `core.host`: the change `SettingChanged`, published when a setting is set, for what keeps something made with it.
  - `core.shell.browser`: `useContextMenu` takes a third argument, to do an item in the page.
- 2046585: A fragment's Durable Objects ask its app runtime (statewalker-root#942): the runtime half answers with `f.answer((op, args) => …)`, the server half asks with `ctx.ask(op, args)`, and the objects reach the runtime's internal `objectCall` (also over `RUNTIME_SERVICE` on Cloudflare). `FragmentLink.answer` and `ServerContext.ask` are new and required, so a hand-made link or context in a test needs them. Cloudflare's `cloudflareConfig` declares a fragment's object classes in its own Worker (bindings, a migration per class, `nodejs_compat`), and `fragmentWorker` binds them as `ctx.objects`; the devkit's workerd and Cloudflare builds put an imported `.wasm` beside the Worker as a module, workerd's configuration binds the catalog's objects, and the browser's wrangler configuration declares them.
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
- 85aad98: What `AgentGate.pass` answers, if anything, is called once the tool's call ended, and it is told what the agent's program calls itself (MCP's `clientInfo`): so the assistant keeps what an outside agent is about to change, and its person undoes it in one step.
- 431fa2f: The theme can follow the system's (`system.workbench/theme`: `light`, `dark` or `system`), and it is each person's own: theirs goes before the workspace's. The owner's choice is in their profile, on every workspace of theirs; any other member's is kept in the workspace, and nobody else sees it. Who only reads may switch the theme too. With `branding.personal: { styles, accent }` an application lets a person choose a named style and an accent colour in the settings (Appearance), for every device of theirs. An accent that would make text unreadable is drawn darker or lighter, and the settings say so. The views shown inside the settings no longer stay as tabs once the settings close. A workspace setting that holds something of each member (`OF_MEMBERS`: its key starts with `members.`) is left out of a runtime's export.
- 4a4eee4: A person's own perspective.
  
  - A view goes to another place, or out of it, in its menu (Places) or with Arrange Views in Places… It is kept for that person, over what the application says, so an update of the application doesn't undo it. Reset Layout puts the views back.
  - Save as a Perspective… keeps the places under a name. Its maker may share it with the workspace, and delete it.
  - An agent may propose one: `ListPerspectives` tells the views there are, `SavePerspective` asks the person first.
  - View has the submenu Perspective for all of it.
  - `viewCommands`, `placesIn` and `placeViews` (`@statewalker/core.sdk`) are how the views of places are found.
  - `describe()` always gives `perspectives`, also the one of an application without places.
- 0c50753: A menu item with `page: "today"` runs its command with the day it is for the person (`date`, as "2026-12-25"), which a runtime cannot know. The icons `tag`, `waypoints` and `calendar-days` are drawn. `OUTLINE_TYPE` (`@statewalker/system.workbench/api`) lets a view open as a tab beside the Outline.
- 3a70700: Each page has its own tabs of files, and each tab its history. A link opens in the tab it is in (`context.open` of a client half's component, `openFile` of the shell), Ctrl+click in a new one; Back and Forward go through what a tab showed; an editor closes with the last tab that shows it. A file opens on the page that asked: a call carries its page (`CommandScope.page`), and `system.files/open` takes `focus: false`. A moved file stays in its tab and its editor.
- e20ed3f: Tools of the hand (`EditorTool.inHand`) stand in a strip at the edge of the document, on a phone in a bar at its foot. A person can pull a group of tools out of the toolbox or the strip: it floats over the document, moved by pointer or arrow keys, until it is put back; its place is kept per kind of document. On a phone the Outline and the Properties panel come from below, and leave the document in sight.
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
- 315dd96: `provide(Token, { facts })`: what a provider is, as plain JSON data (a nature's or a builder's id, title, the fragments it proposes), kept on the contribution and the registry's provider, so a catalog reads it with `declaredContributions` and no `create` run (statewalker-root#1022, ADR fragment-declaration-api, amendment of 2026-12-21).
- d2ff063: Public addresses: what a fragment opens to visitors who have no account has a host name of its own, `https://<name>.sites.example.org`, where nothing of the platform answers. The host's `PUBLIC_ORIGIN` names them and the binding `ADDRESSES` (`AddressesDO`) keeps whose each is. A fragment takes one with `PublicAddresses` and answers there with `provide(Visited, …)`. The devkit serves them at `http://<name>.sites.localhost`.
- 7a4afd1: `ViewType.readerActions` names the actions a member who only reads (a viewer) may run on a view of their own (`params.user`). They run as that member, so each command still checks their access. Every other action stays refused to them, and so does any action on a view that others share.
- 6342ebe: The deprecated declaration API is gone (statewalker-root#1014, ADR fragment-declaration-api): every fragment and application already uses the recommended forms.
  - `commandToken<A, R>(id, meta)` without schemas and without a title no longer compiles: a token's types come from its `input`/`output` schemas, and it has a `title`.
  - `command(token, run, "Title")` is gone: the title is the token's, or `{ title }`.
  - `contributes` is an array only; the function form and the link's `server`, `for`, `instance`, `setting` and `answer` are gone. A start hook gets `(scope: Ctx, f)` with `f.id` and `f.on`, and reaches its server part through its adapter, `scope.get(Token)`.
  - A fragment's `version` comes from its package (`withServer(…, { version })`); hand-written `bindings.workflows` and `reloadOn` are gone: Workflows are the server part's (`defineServer(…, { workflows })`).
  - An undeclared throw in a command always answers `internal` ("Something went wrong"); the `declaresContract` exception is gone.
  - `workspace.require` of a fragment's gateway throws: reach it as a caller with `ctx.get(Token)` (or `requireFor(token, caller)` in the runtime).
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
- 56dd0c8: Workflows of fragments loaded at run time (statewalker-root#983). A host declares one Workflow, `FRAGMENT_WORKFLOW`, and exports its class, `FragmentWorkflow`, which `runtimeWorker(catalog, { shared })` gives; every fragment installed from the archive store then has `ctx.workflows` and `ctx.jobs`, with no configuration of its own. An instance finishes on the archive it started with; an upgrade reaches the instances created after it. New in core.sdk: `loadedWorkflowScopeOf`, `serverWorkflowsOf`, `WorkflowCode`, and the `code` option of `scopedWorkflow`. A host's `LoadedServer` now names its archive (`code`), and `FacetHost` answers `workflowCall` and `jobStart`.
- d0271e4: Passkeys, and keys that are harder to lose.
  
  - A person adds a passkey in Settings > You and signs in with it on a new browser, without an invite or another device. The browser gets a key of its own, which the passkey vouches for once (`/auth/passkeys/add`, `/remove`, `/open`; `@statewalker/core.sdk/access/passkey`).
  - The page asks the browser to keep its data once it holds a person's key, and says once when that browser is the only way into the name.
  - **Changed:** an invite made with `--recover` (`issueInvite` with `recover`) keeps what others shared with the person. To give a name to somebody else, who gets nothing shared with the person before, use the new `--reassign` (`reassign`).
  - **Changed:** a key is the person of one name only, also once it is lost: `POST /auth/enroll` answers 422 for another name, and the page then makes a new key. Of two names that had the same key already, the first to sign in keeps it. The other needs a recovery link. For a name made before, the rule holds from its next sign-in: if its person has lost their browser, recover the name before inviting anybody new.
  - `POST /auth/devices` answers with `passkeys` beside `devices`. `person.devices()` of the page is now `person.ways()`.
- a4b5a59: `Access.hides(uri, folder)` tells whether a path rule hides an address from someone who may read `folder`.
- a4b5a59: A view's React component asks its fragment's server part over HTTP: `ClientContext.request(fragment, path, init)`, with the member's sign-in. The page uses it to show what a project's script answers.
- 30320ac: What the second review of the kitchen sink application found. A view that the runtime brings to the front waits behind while a person writes, and takes the keys when that person's own call opened it. The phone's drawer closes with the view it was opened for. A command's `keywords` come with the menu items of its registry (`menus()`), are translated, and find it in the list of commands. Find Files marks the folders that hold a copy (`copy`), such as what a deployment made.
- 5df17aa: `ServerContext` no longer carries the raw `kv` (statewalker-root#1027): a server part keeps its values in its declared `state` (`defineServer(methods, { state })`), and its tables in `ctx.storage`. Every fragment moved; their keys and stored values are unchanged.
- 5a414ad: The settings show one group at a time, listed with an icon in two parts, Options and Features.
  
  - `settingsGroup` takes an `icon` (a name of the kit's icons) and a `section`: `"options"`, or `"features"` when left out.
  - The kit has shadcn/ui's `Switch`, and the icons `bot`, `git-branch`, `history`, `palette`, `share-2` and `shield-check`.
- f53d52a: An application can ship files for a fragment's server part, such as a model's tables: they are in its folder `shipped/<fragment id>/`, the builds take them to every host, and a fragment that declares `bindings: { shipped: true }` reads its own with `ctx.shipped.read(file, range?)`.
- b15a678: An MCP client can get a short tool list: `AgentGate.tools` says which commands are tools of their own, and the tool `run_command` runs the others by their id, under their own access and approvals. A client chooses in the address (`/mcp?tools=all`, `/mcp?tools=find`), and `AgentGate.instructions` is told its choice.
- 0322780: People sign in to a host with a key of their own, without a password.
  
  - The host's keeper makes a one-time invite link for a name (`statewalker-invite`, in devkit.app.node). The person's browser makes a key pair, takes the name with it, and signs in by itself from then on. A link made with `--recover` replaces a lost key.
  - A deployment names its address in `AUTH_HOST` (`app.example.org`). Without it, people sign in only on the host's own machine.
  - The edge answers `POST /auth/challenge`, `/auth/enroll` and `/auth/sign-in`. `/.well-known/host.json` names the sign-in as `auth.signIn`.
  - `@statewalker/core.sdk/access/sign-in` has the person's side (`proofOf`, `inviteLink`, `inviteIn`), and `access/tokens` the host's (`issueInvite`, `readInvite`, `issueChallenge`, `readChallenge`).
  - The page shows a sign-in screen on a host without the development login. Its runtime is the signed-in person's, unless the address names another.
  - A runtime is created only under the name of the person who creates it, or of one of their teams. Before, any signed-in user could take an address under somebody else's name.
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
- ded7ce3: Standard Schema is the validation API (statewalker-root#1031, ADR fragment-declaration-api, amendment of 2026-12-21): every check calls the schema's own `~standard.validate`. `validate(schema, value)` asks the schema (plain JSON Schema with no `~standard` as `s.json`) and throws for an async one, which `validateAsync` awaits. A command token keeps each schema's `~standard` beside its JSON (non-enumerable, so the published JSON is unchanged), and the runtime checks a command's input, output and declared errors' data with it, awaiting an async schema. Stored state checks each `put` with its key's own schema, so a key may be declared with a Valibot schema (its `default` read for a key never written); `defineServer` refuses an async state schema, and a `put` whose `validate` answers a Promise throws and stores nothing. `openState(kv, declaration)` takes no validator: no host or cell installs one, so a fragment's Worker carries the checkers its own schemas need. `s.*` is unchanged; its `validate` calls `@cfworker/json-schema` directly. The devkit adds `schemaVendorsOf(fragment)` and `checkersIn(bundle)`, the checkers a fragment's schemas need and those a bundle carries.
- 80eb730: Whoever opens a page without an account can press Start in This Browser: the application runs there alone, also without a network, under a name made from the browser's key, and the menu of applications lists those in the browser beside those on the server. Visitors may move one to the server later, where `AUTH_ARRIVALS` lets them and they have room, and take it back. In Settings > People a keeper finds everybody's applications, keys and storage, deletes applications, keys and accounts, sets limits, and cleans up visitors who did nothing for a while, once or every night
- f9644c8: The host counts what each application uses by day (storage, requests, traffic, time, database rows, model tokens), and Settings > Storage and use shows it to its owner. On an open host, visitors and people have a limit of applications and storage, which a keeper changes; a full storage takes no contents, while reading and deleting work. A fragment's server part counts model tokens with `ctx.used`.
- b41ed73: What the third review of the kitchen sink application found.
  
  - A kind of storage nobody can write in says so (`StorageType.readOnly`, `ProjectFiles.readOnly`). An editor's view with the datum `locked` lets nobody type, and the page tells why.
  - `InstanceContext.watch` hears every file under a folder when its URI ends with "/", and tells which file changed.
  - `openFile` has `ownTab`: the tab that has the file already, else a new one, for a place to work at (a problem, a failed test).
  - A language server made of a command checks a file again with `recheck`. Undo and Redo of a new name take the other files along, and a refused name is no longer said after the next one.
  - `plainLine` (`@statewalker/system.files/addresses`) gives a line of Markdown in the words its page shows.
  - "Move to…" in the File menu is called "Move This Application…".
- 297444f: The host reads `?token=` only in a WebSocket's address. Every other request needs `Authorization: Bearer`: with a token in its address it gets a 401. `bearer` reads the header only; `socketBearer` also reads the address.
- 458e78a: An editor's tool may have a value: `EditorTool.value` is a choice, a number or a text, and the page draws it in the toolbox, the "…" menu and the menus. `run` is left out on such a tool. The zoom, the page number, the paragraph's style and the count of changes are tools now, so a bar without room puts the choices in "…" and keeps one row. `Frame`'s `bar` is optional, and `ZoomControl`, `PageControl` and `ThumbnailsToggle` of `@statewalker/fragment.office/frame` are gone.
  
  Tools `atSelection` stand beside what is selected, which an editor tells with `context.selection`: in a text behind a handle in the margin before the paragraph (a click, or Alt+F10), on a canvas beside the shape. The Word and the Markdown editor have the handle; the rich text editor's own opens the marks too, and its bar over selected words is gone.
- 52e8000: Two file panes, side by side in the centre (`ShowPanes`, View › Two File Panes): a file opened from one shows over the list of the other, by the mouse or the keys, and Escape brings the list back. F5 and F6 copy and move to the opposite folder. Each page keeps its own folders in them. A client half makes such a pair of its own views with `opposite` in `SurfaceInfo`, and `openOpposite` of the shell. An entry of an application's `layout` may give a `place`, as a view type does: beside another view, floating, with a size.
- c807eae: Two people who type in one file lose nothing (at the very same place, their letters may mix).
  
  - A view type names the fields several people write in place in `texts`: a write over a text someone else changed since is refused `stale`.
  - `draftText` puts both changes together and writes again; `sent` runs a Save once all that was typed is taken. `mergeTexts` and `textEdits` are new.
  - Undo in the text editors takes back one's own typing alone.
- 06b3ece: Typed stored state (statewalker-root#1027, ADR fragment-declaration-api, amendment "typed stored state"): `defineServer(methods, { state })` declares a server part's stored state with `s.*` schemas, and its methods reach it as `ctx.state`, typed (`ServerOf<Api, typeof state>`, `ServerContext<typeof state>`): `get` (a key never written reads its schema's `default`, typed without `undefined`), `put` (checked against the schema by the host's validator: a mismatch throws and stores nothing), `delete`, and `state.map(name)` for a family of keys declared `s.map(schema)`, stored as `<name>/<sub>`. Keys keep their names and JSON values. The builders type a `default` (`s.integer({ default: 0 })`), `s.json<T>(schema, { default })` takes one, and `stateDeclarationOf(server)` reads a declaration. `@statewalker/core.host/testing` adds `serverInstance(server, stored)`, a server part on its own over seeded stored state.
- 42c7c32: A file or a folder whose name holds `#`, `?` or `%` is the same file for every fragment: `Resource.uri`, `ResourceView.uri`, the change stream and a project's `uri` are addresses with these characters escaped, so each leads back to its file. Builds, git's status, versions of documents, wikis, the search, sites and TypeScript follow such files, and projects in such folders.
  
  `core.sdk`: `childUri` escapes the name (or path) it is given and `nameOf` gives the name as it is; new `pathIn` (the path of a URI in a folder), `uriPath` and `plainUri`. Code that cut a `uri` into a path by its length, or joined one with a path, uses `pathIn` and `childUri`.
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
- 447d8b1: A view type's typed change can name the open objects it reloads (statewalker-platform#554): `on` takes `changeWhen(Token, (payload, params) => boolean)` beside a plain token, and the hub reloads only the objects whose filter accepts the change's payload and their params (`reloadsOn`, `ViewChange`, `ChangeFilter` in `@statewalker/core.sdk/views`).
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
- 07209f0: A setting may say what it lacks on this host (`SettingSpec.lacks`: a text and when it holds), and the settings show it under the setting: the search by meaning without a model (#1109). "Editor for {types}" names the editors in the interface language (#1112).
- 07209f0: A settings group may say that its settings count for everyone though the owner keeps them (`everyone: true`), and its page no longer calls them "Your own settings": the agents' model (#1113).
- 6b9901d: Typed results and error envelopes on every wire (statewalker-root#1006, ADR fragment-declaration-api, point 10). The JSON API, a command's routes and the edge answer every failure `{ error: { code, message, data? } }` (it was `{ error: <message> }`): a command's failure with its code and status (`invalid-input` 400 with `data.problems`, a declared code 422, `internal` 500), a refusal with the code of its status (`bad-request`, `unauthenticated`, `forbidden`, `not-found`, `method-not-allowed`). The OpenAPI document gives each http-exposed command its `200` (its output), `400`, `422` (`oneOf` its declared errors' envelopes), `500` and `403`. MCP tools carry their `title`, an `outputSchema` (a non-object output wrapped as `{ result }`) and their declared codes in the description; a result is `structuredContent`, a failure `isError` with `structuredContent: { code, data }`. core.sdk's `failureOf(body, status)` turns a failed reply into a `CommandFailure`; `testApplication`, the devkit's clients and the page throw it, with `code`, `data` and `status`.
- ff959f3: Workflows by value (ADR fragment-declaration-api, amendment of 2026-12-21; statewalker-root#1026). A server method names a Workflow by the value its server part declares, never by its name: `ctx.jobs.start(Flow, { title, params })` and `workflowOf(ctx, Flow)`, the value found by identity among the declared ones (one not declared throws). The handle types the call: its params (a `WorkflowEntrypoint<P>` class's by its generic, `workflow(fn)`'s by its `WorkflowRun<P, S>` argument) and its result, inferred into `WorkflowHandle<P, O>`, so `status().output` is typed (`WorkflowParams`, `WorkflowOutput`, `WorkflowOf`). Breaking: the string forms are removed, `jobs.start("name", …)` and the context's Workflows by name (`ctx.workflows.<name>`, `workflows["name"]`); `ServerContext.workflows` is now `ServerWorkflows`, reached through `workflowOf`. A Workflow's name, its key in `defineServer(methods, { workflows })`, stays its identity on the hosts and in the jobs and instances that store it: each fragment's contract test records the names.
- 7f1f769: An owner can invite people to their workspace, where the host's keeper allows it (`AUTH_INVITES=1`). View > Team makes a link for one person, with a role and a time limit; the Invitations view tells what became of each and cancels one.
  
  - `POST /auth/invite`, `/auth/invited` and `/auth/decline`. The host signs the link and gives it to the owner's own page only: an agent, or the code of a runtime, cannot make one. The runtime keeps a record without the link. Taking the link gives the person the role it was made for.
  - `Members.invites` and `Members.cancelInvite` (`@statewalker/core.sdk`), for fragments; the runtime methods `invites` and `cancelInvite`.
  - The page of an invited person says who invites them and to what, with Join and Decline.
  - The page of a workspace opens for the people it is shared with. Before, it started for its owner only.
  - A refusal with status 409 or 410 now has the code `conflict` or `gone`.

### Patch Changes

- 406e42d: An editor that closes writes only what was typed in it. One nobody typed in no longer writes the text it holds, which could put an older text over a newer one.
- c9b8dbc: Files and folders dragged from the computer onto the explorer or a file panel are uploaded there, and dragging a selected row takes the whole selection.
  
  - `core.shell.browser`: `useDrop` takes files of the computer with `onFiles`; `droppedFiles` reads a drop with its folders. A page refuses such files where no view takes them, so the browser no longer opens one in its place.
  - `system.files`: `Upload` takes files in folders (`photos/a.jpg`), empty `folders` and `onClash`. Uploading onto a name that is taken now asks whether to replace it, keep both or skip it, where it was written over before; without a page and without `onClash` it is refused (`unavailable`). `PlaceFiles` settles the names of files before they are sent.
  - A file whose name holds `#`, `?` or `%` opens, copies and moves under its whole name: `list`, the tree and the file commands give its address escaped.
- 9e99dc2: Editor text is no longer lost silently (statewalker-root#906). `draftText` keeps typing not yet sent over a remote text, sending it at once. When a file changes elsewhere while an editor's typing is unsaved, autosave stops and the text, TypeScript, Markdown and rich-text (Portable Text) editors show a conflict with "Keep mine" and "Take theirs" (`editorConflict()` in `@statewalker/core.sdk/a2ui`).
- 377ed2e: Unsaved typing is no longer lost when its storage can't be opened as the runtime starts again (a locked vault with no page to unlock it, a storage that is away). It is kept until the file opens again: by itself once the storage is there, or when somebody opens the file.
  It goes with its file when that moves, and is dropped when the file is deleted (`ViewsApi.moveUnsaved`).
- 8e05b9f: A fragment installed at run time can end a Worker it loaded, as a fragment of the build can: its `ctx.loader` handle has `dispose()` where the host's has it (CellB), and lacks it where the host ends none (workerd, Cloudflare). Before, a Worker in an endless loop went on for good, and its id stayed stuck (statewalker-platform#819). `WorkerLoader`'s type says so.
- 69eb9e6: A page open for longer than its session (an hour) keeps working (statewalker-platform#599): it signs in again ten minutes before the session ends, or when a call is refused for its token after the computer slept, and its views' connection moves to the new session once what runs on it is answered. The links it narrowed (a sandbox's) follow. A person the host does not know any more is told that they have no access, instead of a server that does not answer. A tab that runs the platform itself gets a token that lasts as long as the tab. `SESSION_TTL` (core.sdk) says how long a session holds.
- 5290d7e: What changes while the open views come back after the runtime slept is stored at once: a file opened, closed, moved or deleted, or typing, while a slow or locked storage holds up the others, is no longer forgotten when the runtime sleeps again before all are open.
  A runtime that slept with a load still under way no longer stores its older views over those of the one after it, which could bring back older unsaved typing.
- 36505e5: A caller's path rules are asked about every resource URI a call names, as the workspace opens it: with spaces or control characters in its path, or its scheme in capitals. A name keeps those characters. A scheme with an empty view or two of them (`resource+://`) opens nothing.
- a4f8e7a: What the agents' review of the kitchen sink found, mended. Undo keeps one's own words while others write in the page; Escape leaves a table's cells, and a closed dialog gives the keys back; a server that runs no scripts says so in the page, the schedule and the deployment; notices of processes say how a run ended (`JobInfo.outcome`) and go once their request is over; members who only read are asked in dialogs too, and tick no tasks; a chart follows its table; a live cell says that it can't ask the network; the view of deployments has the visitors' address to open and copy.
- 6af4e94: The app runtime checks every command it runs, on every path (the JSON API, MCP, an http-exposed command, a view's action, a nested command; statewalker-root#1005, ADR fragment-declaration-api). The input is checked first: a refused input is `invalid-input`, `data.problems: [{ at, message }]`, each problem told by its property's `description`, under the runtime's `error.invalid-input` text. A declared error (`fail`) is answered `{ code, message, data }`, its message the fragment's `error.<code>` text, by default the schema's `description`. Anything else is `internal` (`error.internal`), the details logged and never sent. The result is checked against `output`, and a mismatch is `internal`. A nested command's failure keeps its code only if the outer command declares it with a schema its data fits. `entry` answers a failure with 400, 422 or 500, its message and `failure`. The runtime's texts are in namespace `runtime`, English by default. core.sdk's `command()` no longer checks the input itself, so no server part bundles the validator. Commands of the old API (no `output`, no `errors`) keep their own thrown errors until they migrate.
- 447ada6: Floating windows of the dock behave: they stay under dialogs and menus and inside the page, come back after a reload even when every view floats, and are never where a new view opens. A client half says `embeds: true` for a view that shows an embedded page, which is then not loaded again when its tab is hidden or moved.
- 9b8d106: Many sessions at once on one server.
  
  - `core.sdk`: a token's signature is checked once and remembered (the last 1000 tokens), not on every call at the edge and in the runtime. Its expiry, its revocation and its rights are still checked on each call. `verifyToken` answers `isRevoked(ids)` in place of the `verified` token. With 100 sessions at once, a server on CellB answers more than twice as fast.
  - `devkit.app.node`: a scenario's `connect(runtime, kind, token)` takes a session token, so it connects as any member and not only as the runtime's owner.
- e76cd4f: The edge narrows the caller's token to the runtime it calls (`forRuntime`, `@statewalker/core.sdk/access/tokens`), on every route and WebSocket, so what runs in a runtime cannot use its callers' tokens at another. A token sent to `revoke` stays at the edge: the runtime gets the id that revokes it. `authorizeProfileWrite` takes the runtime that writes. A sealed token, which cannot be narrowed, is a 401.
- dfb2347: What the host said in a token, a challenge or an invite is read from its first block, without running the blocks its holder added; a token narrowed by a regular expression (`.matches()`) is refused.
