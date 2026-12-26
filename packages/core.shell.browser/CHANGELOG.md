# @statewalker/core.shell.browser

## 0.1.0

### Minor Changes

- 6f04cf7: The core packages' names and boundaries before the first publish (statewalker/statewalker-root#952, ADR package-names-and-boundaries; after #948). `core.sdk` is what fragments are written against: it was `core.kernel`, and now also holds access (`./access`, `./access/tokens`, `./access/peer`) and the registry of files backends (`./files`). `core.host` is what every host shares: it was `core.app-runtime`, with the one HTTP entry as `./edge`. `core.shell.browser` is the page: `core.page.browser` (now `./connection` and `./vault`) and `core.workbench.view-shadcn` in one package. None of the old names was published.
- 3a3acfd: The settings dialog draws a group, "Data kept in this browser": it shows how much the page's address keeps in the browser, what clearing it would cost, and lets the person protect it from automatic clearing and save a copy of the files.
- a392c9d: A toolbox, menus and shortcuts that follow the document worked in. They come with its editor and go with it; Undo and Redo stay in the Edit menu, greyed when there is nothing to undo.
  
  - `InstanceContext.tools(tools)` (`@statewalker/core.sdk/client`): an editor or a viewer gives the page its tools (`EditorTool`). A React component uses `useDocument` and `ToolControls` (`@statewalker/core.shell.browser`).
  - `createCodeEditor`'s `tools` and `more` options (`@statewalker/system.files/code-editor`): Undo, Redo, Find and Save, and an editor's own.
  - A key pressed in a document no longer runs the Edit menu's shortcut for the file selected in the explorer: Delete on a spreadsheet's cell asked to delete the file.
  - Icons `undo-2`, `redo-2`, `bold`, `italic` and `code`.
- c290766: Fragments tell the explorer what they know about files, by providing `FileProgress`, `FileStatus`, `FileFields`, `FilePreview` and `FileActions` of `@statewalker/system.files/api`. The tree and the panels show a badge and a progress bar, File Properties shows everything, and the context menu adds the actions offered on the selection. The commands `system.files/info` and `system.files/actions-for` give the same to a page or an agent, as the caller. `useContextMenu` takes the items to ask for when its menu opens.
- 4eb4072: A file panel shows its files as thumbnails: "Thumbnails" in its "…" menu. A client half draws small pictures of the files of a MIME type a browser has no image of with `renderer.thumbnail(mime, draw)`; `pageThumbnails` of `@statewalker/core.shell.browser` finds them.
- 2644e21: The page has a dialog to find one thing by typing. Ctrl+P (Cmd+P) lists the commands of the menu bar with their keys (View > Find a Command…), and a client half shows its own list with `openPicker`. A page item (`renderer.pageItems`) takes a `key`, which works while typing too, unless the editor typed in uses it itself. `recentFiles()` answers the files last opened on the page. The kit's `CommandDialog` takes `shouldFilter`.
- aae07d5: First release of the platform's packages on npm (statewalker/statewalker-root#952): the core packages (`core.sdk`, `core.host` and its three hosts, `core.shell.browser`, `core.ui.view-shadcn`), the application builder for Node (`devkit.app.node`) and the `system.*` fragments, enough for an application to build and boot from npm.
- 6b517ba: Fragments contribute help.
  
  - `HelpSource` (`@statewalker/system.workbench/api`): any number of fragments provide it on the workspace, each giving pages, groups of the contents and terms with synonyms, translated by the fragment's own messages under `help.*`. An application shows them with the `system.help` fragment.
  - The menu bar's Help menu has a declared group, `help`.
  - A menu item's `page: "view"` passes the id of the view in front to its command, and its key works while typing.
  - The explorer contributes its pages. The icon `circle-help` is new.
  - A floating window that shows no file no longer takes the toolbox, the document's menus and the Outline from the document beside it.
- 297444f: A person can use several devices, each with its own key. Settings > You lists them, removes one, and links another with a QR code and six digits compared on both.
- c77dda1: Menus have named groups, in one declared order, with titles and submenus.
  
  - `menuGroup({ menu, id, title, submenu, order })` (`@statewalker/core.sdk`) declares a group of a menu; an item names it in `group` and its place there in `order`. An id is a dotted path: "open.storage" is inside "open". A group no one declares comes after the others.
  - The workbench declares the groups of File, Edit and View; the explorer those of its "…" menu and its rows' context menu.
  - A menu item in the menu `commands` shows only in the list of every command (Ctrl+P). Refresh and Collapse All moved there from File and View; Settings moved from View to File.
  - `L10n.menuGroups` translates the titles (`menuGroups.<menu>.<id>`).
  - `PointMenuEntry` has `heading` and `items` (a submenu).
- 3a23980: Each tab has a menu that moves its view without dragging: to the left, the centre or the right, into a floating window, or back to where it would open by itself. It opens by its button, a right click or the keyboard, and the choice is remembered per view type in this browser.
- 020efa4: A member can leave a workspace from View > Team, and Settings > You says who this browser signs in as and signs it out.
  
  - `Members.leave` (`@statewalker/core.sdk`): a member gives up their own access. Refused to the owner, to an agent, and to somebody who is here through a team.
  - Signing out deletes this browser's key, the only one that opens the name: it asks first.
  - A page whose person has no access any more says so, and offers their own workspace. Before, it said that the server was not answering, and kept trying.
  - The local server (`pnpm serve`) closes a page's connections when the runtime ends them, as the deployed host does.
- 54c136f: A platform in the browser tab needs no login, and a deployment has no development sign-in.
  
  - The tab's worker signs its own page in (`POST /auth/local`, answered by `serveBrowserHost` and never by the application's Worker). It no longer sets `AUTH_DEV`.
  - `buildWorkerd()` and `buildCloudflare()` leave `POST /auth/dev-login` out of the Worker, so `AUTH_DEV` opens nothing there. `{ devLogin: true }` keeps it: `runOnHost` and `serve` build with it. A deployment that relied on `AUTH_DEV` gets invite links instead (`statewalker-invite`).
- e47e504: A panel can follow the file worked in, and a fragment can follow the files a member moves.
  
  - `useWorkedFile()` (`@statewalker/core.shell.browser`): the file whose editor or viewer is the one worked in, as the Outline follows it.
  - `FileMoves` (`@statewalker/system.files/api`): a fragment that provides it on the workspace hears of each rename and move a member's command made, and acts as that member.
- e983617: For the rich-text editor's tools in the page's toolbox.
  
  - `Icon` has `code-xml`, `list-checks`, `list-ordered`, `minus`, `strikethrough` and `table`.
  - The page's styles draw a code block without a border, with its language on its corner. The tables' styles moved to the rich-text fragment, whose `styles.css` an application with it imports.
- 41c9fb1: A file opens at a place of it: a page, a slide, the rows of a sheet, lines, or a section by its key. A click on a search result goes there.
  
  - `openFile(uri, { place })` (`@statewalker/core.shell.browser`) opens a file at a `DocumentPlace`. The page keeps the place until the document can go there.
  - `InstanceContext.places(go)` (`@statewalker/core.sdk/client`), and `useDocument`'s `goTo`: an editor or a viewer tells how to go to a place.
  - `createCodeEditor`'s `places` option (`@statewalker/system.files/code-editor`) goes to a line, and `headingAt` (`./addresses`) finds a section's heading by its key.
- 78b2326: An Outline panel (View > Outline), on the right, for every editor: the headings, declarations, keys, rules or elements of the document worked in, as it is typed. It marks where the cursor is, and choosing an entry goes there.
  
  - `InstanceContext.outline(outline)` (`@statewalker/core.sdk/client`): an editor or a viewer gives the page its outline (`DocumentOutline`: entries, the active one, `go`). `headingEntries` nests a list of headings.
  - `createCodeEditor`'s `outline` option (`@statewalker/system.files/code-editor`) reads it from the text's syntax: Markdown, JavaScript, TypeScript, JSON, CSS, HTML and XML.
  - An editor opened in a tab behind another now gets its language's colours.
- 0c50753: A menu item with `page: "today"` runs its command with the day it is for the person (`date`, as "2026-12-25"), which a runtime cannot know. The icons `tag`, `waypoints` and `calendar-days` are drawn. `OUTLINE_TYPE` (`@statewalker/system.workbench/api`) lets a view open as a tab beside the Outline.
- e4abce8: The page's sides fold away with a button and come back as wide as they were, and their tabs show icons. On a phone the views of the sides open in drawers, from a bar at the foot. A file's editor fills its tab. The setting `system.workbench/menu-bar` hides the menu bar behind one button.
- 3a70700: Each page has its own tabs of files, and each tab its history. A link opens in the tab it is in (`context.open` of a client half's component, `openFile` of the shell), Ctrl+click in a new one; Back and Forward go through what a tab showed; an editor closes with the last tab that shows it. A file opens on the page that asked: a call carries its page (`CommandScope.page`), and `system.files/open` takes `focus: false`. A moved file stays in its tab and its editor.
- 5a414ad: The settings show one group at a time, listed with an icon in two parts, Options and Features.
  
  - `settingsGroup` takes an `icon` (a name of the kit's icons) and a `section`: `"options"`, or `"features"` when left out.
  - The kit has shadcn/ui's `Switch`, and the icons `bot`, `git-branch`, `history`, `palette`, `share-2` and `shield-check`.
- e15d370: `CopyValue`, exported for client halves: a value to copy with its Copy button, as the page's `CopyText` type draws it, with the button's words in the interface language. `CopyText` is now drawn by it.
- 0322780: People sign in to a host with a key of their own, without a password.
  
  - The host's keeper makes a one-time invite link for a name (`statewalker-invite`, in devkit.app.node). The person's browser makes a key pair, takes the name with it, and signs in by itself from then on. A link made with `--recover` replaces a lost key.
  - A deployment names its address in `AUTH_HOST` (`app.example.org`). Without it, people sign in only on the host's own machine.
  - The edge answers `POST /auth/challenge`, `/auth/enroll` and `/auth/sign-in`. `/.well-known/host.json` names the sign-in as `auth.signIn`.
  - `@statewalker/core.sdk/access/sign-in` has the person's side (`proofOf`, `inviteLink`, `inviteIn`), and `access/tokens` the host's (`issueInvite`, `readInvite`, `issueChallenge`, `readChallenge`).
  - The page shows a sign-in screen on a host without the development login. Its runtime is the signed-in person's, unless the address names another.
  - A runtime is created only under the name of the person who creates it, or of one of their teams. Before, any signed-in user could take an address under somebody else's name.
- 6b199ad: A view type says where its views would like to open: `viewType({ place })` takes one wish or a list, a zone (`main`, `side`, `aside`, `floating`) or a side of another view type's open view, and the page uses the first that can be met. The hub sends every surface its view type's name, and its `place`, at `/surface`.
- 89a7782: A client half's component hears the changes of a file it shows beside its own: `InstanceContext.watch(uri, changed)`. The page's styles draw a note shown inside another.
- 7f1f769: An owner can invite people to their workspace, where the host's keeper allows it (`AUTH_INVITES=1`). View > Team makes a link for one person, with a role and a time limit; the Invitations view tells what became of each and cancels one.
  
  - `POST /auth/invite`, `/auth/invited` and `/auth/decline`. The host signs the link and gives it to the owner's own page only: an agent, or the code of a runtime, cannot make one. The runtime keeps a record without the link. Taking the link gives the person the role it was made for.
  - `Members.invites` and `Members.cancelInvite` (`@statewalker/core.sdk`), for fragments; the runtime methods `invites` and `cancelInvite`.
  - The page of an invited person says who invites them and to what, with Join and Decline.
  - The page of a workspace opens for the people it is shared with. Before, it started for its owner only.
  - A refusal with status 409 or 410 now has the code `conflict` or `gone`.

### Patch Changes

- a21c2b1: The hub's view tabs and typed changes (statewalker-root#1007, ADR fragment-declaration-api, points 5 and 12). `ViewType` carries `title`, `icon` and `on`; the hub sends each surface its type's title (as its `load` translated it) and icon in its data model at `/surface` (`SurfaceTab`), and the page names a tab no client half describes from it, so an A2UI-only fragment needs no client half. Typed changes go out on the workspace (`Workspace.publish`, `onPublish`), from an adapter's `publish` or a server part's `ctx.emit(changed(Token, payload))`; the runtime holds one subscription per workspace and the hub reloads each open object whose type declares the change once per turn, however many came (`RuntimeViews.changed`). `reloadOn` is deprecated.
- d7fb7b5: A notification marked `quiet` is listed by the bell without a toast: what the settings under Notifications ask for a kind set to "List only".
- dc68878: A bell in the page's header lists the notifications after their toasts are gone: how many are new, what each said and when, and its buttons while the runtime still holds it. The list is kept in this browser, for 30 days and at most 100. A runtime that started again no longer has its first notifications taken for ones already shown. The kit has the `bell` icon.
- e6e2aea: The page reconnects however long its server was away, and signs in again when a connection is refused for its token: its views and its storages stopped trying after the first failed attempt. The header says how the connection stands, and while the server does not answer, a toast says what that means, with Try again. `@statewalker/core.shell.browser/connection` exports `pageLink` (`PageLink`, `LinkState`).
- 734a0fa: The peer range of `react` and `react-dom` is `^19.0.0`, which these packages need. It said `>=18`, but an install with React 18 failed.
- e7b63ca: The page's styles draw the rich-text editor's field for Markdown it has no blocks for (`.sw-pt-source`).
- 447ada6: Floating windows of the dock behave: they stay under dialogs and menus and inside the page, come back after a reload even when every view floats, and are never where a new view opens. A client half says `embeds: true` for a view that shows an embedded page, which is then not loaded again when its tab is hidden or moved.
- 4e42a10: Showing a view that is already open behind another tab brings it to the front: from the menus, their keys, the status and activity bars, a notification's button, the explorer's context menu and the Jobs list. Only the page that asked moves, except for the commands that already brought their view forward on every page (opening an editor, a chat or a process view). `Workbench.focus(surfaceId, { user, page })` brings a view to the front on one page of one member, and `Workbench.focusOutput` does it for a command's output.
- 0714178: An application's page, and a fragment's archive, can use a package whose modules import a stylesheet (Observable's inputs): the build leaves the stylesheet out instead of failing. The page's styles have those of a live cell in a note.
- 6b9901d: Typed results and error envelopes on every wire (statewalker-root#1006, ADR fragment-declaration-api, point 10). The JSON API, a command's routes and the edge answer every failure `{ error: { code, message, data? } }` (it was `{ error: <message> }`): a command's failure with its code and status (`invalid-input` 400 with `data.problems`, a declared code 422, `internal` 500), a refusal with the code of its status (`bad-request`, `unauthenticated`, `forbidden`, `not-found`, `method-not-allowed`). The OpenAPI document gives each http-exposed command its `200` (its output), `400`, `422` (`oneOf` its declared errors' envelopes), `500` and `403`. MCP tools carry their `title`, an `outputSchema` (a non-object output wrapped as `{ result }`) and their declared codes in the description; a result is `structuredContent`, a failure `isError` with `structuredContent: { code, data }`. core.sdk's `failureOf(body, status)` turns a failed reply into a `CommandFailure`; `testApplication`, the devkit's clients and the page throw it, with `code`, `data` and `status`.
- Updated dependencies [e22d5d6]
- Updated dependencies [3c1419c]
- Updated dependencies [6f04cf7]
- Updated dependencies [1c1019d]
- Updated dependencies [5723ec7]
- Updated dependencies [b4bc121]
- Updated dependencies [406e42d]
- Updated dependencies [d9eca5b]
- Updated dependencies [9e99dc2]
- Updated dependencies [a392c9d]
- Updated dependencies [0cc333f]
- Updated dependencies [c290766]
- Updated dependencies [4eb4072]
- Updated dependencies [2644e21]
- Updated dependencies [aae07d5]
- Updated dependencies [c9df45d]
- Updated dependencies [75919ce]
- Updated dependencies [6b517ba]
- Updated dependencies [a21c2b1]
- Updated dependencies [2d3f975]
- Updated dependencies [b5dad27]
- Updated dependencies [297444f]
- Updated dependencies [70cf1f6]
- Updated dependencies [c77dda1]
- Updated dependencies [3a23980]
- Updated dependencies [020efa4]
- Updated dependencies [54c136f]
- Updated dependencies [e983617]
- Updated dependencies [dc68878]
- Updated dependencies [2046585]
- Updated dependencies [ba3dac1]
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
- Updated dependencies [9fdb4af]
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
- Updated dependencies [3b95c06]
- Updated dependencies [24191dc]
- Updated dependencies [37c79b5]
- Updated dependencies [0ec70ff]
- Updated dependencies [f7c3e4e]
- Updated dependencies [40181f0]
- Updated dependencies [8e4602b]
- Updated dependencies [fbf0c3b]
- Updated dependencies [447d8b1]
- Updated dependencies [6b199ad]
- Updated dependencies [89a7782]
- Updated dependencies [6b9901d]
- Updated dependencies [51df3a4]
- Updated dependencies [ff959f3]
- Updated dependencies [7f1f769]
  - @statewalker/core.sdk@0.1.0
  - @statewalker/core.host@0.1.0
  - @statewalker/core.host.browser@0.1.0
  - @statewalker/core.ui.view-shadcn@0.1.0
  - @statewalker/system.workbench@0.1.0
