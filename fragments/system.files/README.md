# @statewalker/system.files

The files of every application: reading and writing the storage behind each Mount, the file commands (create, rename, copy, move, delete, upload, download), Projects and their natures, the change stream `ProjectChanges`, and the text editor. Other fragments reach files only through it.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`system.files/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `changes` | Changes | read | agent, mcp |  |
| `watch` | Watch files | read |  | `bad-uri`, `storage-unavailable` |
| `projects` | Projects | read | agent, mcp |  |
| `project-of` | Project of a resource | read | agent, mcp | `bad-uri` |
| `set-natures` | Set the Kinds of a Project | write | agent, mcp | `bad-uri`, `storage-unavailable`, `not-a-project`, `bad-manifest`, `declared` |
| `open-as-project` | Open as Project… | write | agent, mcp | `bad-uri`, `storage-unavailable`, `unavailable`, `no-folder`, `not-a-folder`, `already-a-project`, `inside-a-project`, `holds-a-project`, `not-here` |
| `natures` | Natures | read | agent, mcp | `bad-uri`, `storage-unavailable` |
| `save` | Save | write |  | `bad-uri`, `storage-unavailable` |
| `read` | Read a file | read | agent, mcp | `bad-uri`, `storage-unavailable`, `not-a-file` |
| `read-document` | Read a document | read | agent, mcp | `bad-uri`, `storage-unavailable`, `not-a-file`, `no-section`, `unreadable` |
| `write` | Write a file | write | agent, mcp | `bad-uri`, `storage-unavailable`, `no-content` |
| `edit` | Edit a part of a file | write | agent, mcp | `bad-uri`, `storage-unavailable`, `not-a-file`, `not-text`, `not-there`, `several-there`, `changed-meanwhile` |
| `stat` | What is at a URI | read | agent, mcp | `bad-uri`, `storage-unavailable` |
| `list` | List a folder | read | agent, mcp | `bad-uri`, `storage-unavailable` |
| `find-files` | Files of the projects | read |  |  |
| `mime-type` | MIME type | read | agent, mcp | `bad-uri` |
| `edit-document` | Change a document | write | agent, mcp | `bad-uri`, `storage-unavailable`, `not-a-file`, `not-a-document`, `unreadable`, `not-there`, `several-there`, `edit-section`, `no-cell`, `no-sheet`, `one-place`, `would-lose`, `cannot-change`, `no-version`, `changed-meanwhile` |
| `new-document` | Make a document | write | agent, mcp | `bad-uri`, `storage-unavailable`, `exists`, `not-a-document`, `unreadable` |
| `open` | Open | read |  | `bad-uri`, `storage-unavailable`, `unavailable`, `no-selection`, `not-found`, `not-a-view`, `no-editor`, `not-its-editor` |
| `show-file` | Show a file | read |  | `bad-uri`, `storage-unavailable`, `not-found`, `not-a-file` |
| `open-with` | Open With… | read |  | `bad-uri`, `storage-unavailable`, `unavailable`, `no-selection`, `not-found`, `not-a-view`, `no-editor`, `not-its-editor` |
| `open-file` | Open File… | read |  | `bad-uri`, `storage-unavailable`, `unavailable`, `no-selection`, `not-found`, `not-a-view`, `no-editor`, `not-its-editor` |
| `views-of` | Views of a file | read | agent, mcp | `bad-uri` |
| `editors-for` | Editors for a file | read |  | `bad-uri` |
| `configure-default-editor` | Configure Default Editor… | write |  | `unavailable`, `bad-uri`, `no-selection`, `not-its-editor` |
| `new-file` | New File… | write | agent, mcp | `bad-uri`, `storage-unavailable`, `unavailable`, `no-project`, `not-a-name`, `exists`, `no-editor`, `not-its-editor` |
| `new-folder` | New Folder… | write | agent, mcp | `bad-uri`, `storage-unavailable`, `unavailable`, `no-project`, `not-a-name`, `exists` |
| `rename` | Rename… | write | agent, mcp | `bad-uri`, `storage-unavailable`, `unavailable`, `no-selection`, `not-a-name`, `exists`, `cannot-move`, `rename-root` |
| `move` | Move | write | agent, mcp | `bad-uri`, `storage-unavailable`, `unavailable`, `nobody-to-ask`, `declined`, `not-found`, `not-a-folder`, `move-root`, `into-itself`, `cannot-move`, `cannot-copy`, `exists`, `not-moved` |
| `delete` | Delete | write | agent, mcp | `bad-uri`, `storage-unavailable`, `unavailable`, `no-selection`, `delete-root`, `not-deleted` |
| `delete-for-good` | Delete for Good… | write |  | `bad-uri`, `storage-unavailable`, `unavailable`, `no-selection`, `delete-root`, `not-deleted` |
| `duplicate` | Duplicate | write | agent, mcp | `bad-uri`, `storage-unavailable`, `unavailable`, `nobody-to-ask`, `declined`, `not-found`, `not-a-folder`, `move-root`, `into-itself`, `cannot-move`, `cannot-copy`, `no-selection`, `not-duplicated` |
| `copy` | Copy | read |  | `no-selection` |
| `cut` | Cut | write |  | `no-selection` |
| `paste` | Paste | write |  | `bad-uri`, `storage-unavailable`, `unavailable`, `nobody-to-ask`, `declined`, `not-found`, `not-a-folder`, `move-root`, `into-itself`, `cannot-move`, `cannot-copy`, `no-project`, `nothing-to-paste` |
| `copy-to` | Copy to a folder | write | agent, mcp | `bad-uri`, `storage-unavailable`, `unavailable`, `nobody-to-ask`, `declined`, `not-found`, `not-a-folder`, `move-root`, `into-itself`, `cannot-move`, `cannot-copy` |
| `move-to` | Move to a folder | write | agent, mcp | `bad-uri`, `storage-unavailable`, `unavailable`, `nobody-to-ask`, `declined`, `not-found`, `not-a-folder`, `move-root`, `into-itself`, `cannot-move`, `cannot-copy` |
| `upload` | Upload Files… | write |  | `bad-uri`, `storage-unavailable`, `unavailable`, `no-project`, `not-a-folder`, `not-a-name` |
| `place-files` | Names for an upload | write |  | `bad-uri`, `storage-unavailable`, `unavailable`, `no-project`, `not-a-folder`, `not-a-name` |
| `download` | Download | read |  | `bad-uri`, `storage-unavailable`, `no-selection`, `not-a-file`, `too-large` |
| `copy-path` | Copy Path | read |  | `no-selection` |
| `mount` | Mount a project | write |  | `mounted`, `not-a-mount-point`, `mount-point-taken` |
| `edit-mount` | Edit Mount | write |  | `no-mount`, `not-a-mount-point`, `mount-point-taken` |
| `unmount` | Unmount… | write |  | `unavailable`, `bad-uri`, `no-mount` |
| `list-trash` | List the Trash | read |  |  |
| `restore-from-trash` | Restore from the Trash | write |  | `bad-uri`, `storage-unavailable`, `not-in-trash`, `not-yours`, `taken`, `covered`, `not-restored` |
| `empty-trash` | Empty Trash… | write |  | `bad-uri`, `storage-unavailable`, `unavailable`, `not-in-trash`, `not-yours` |
| `show-trash` | Trash | read |  |  |
| `storage-types` | Storage Types | read | agent, mcp |  |
| `mount-storage` | Mount Storage… | write |  | `unavailable`, `bad-uri`, `no-storage-type`, `missing-parameter`, `bad-parameter`, `vault-refused`, `not-a-mount-point`, `mount-point-taken`, `mounted` |
| `configure-mount` | Configure Storage… | write |  | `unavailable`, `bad-uri`, `no-storage-type`, `missing-parameter`, `bad-parameter`, `vault-refused`, `not-a-mount-point`, `mount-point-taken`, `no-mount`, `secret-again` |
| `reconnect` | Reconnect | write | agent, mcp | `bad-uri`, `no-mount` |
| `info` | What is known about files | read | agent, mcp |  |
| `actions-for` | Actions on files | read |  |  |
| `baseline` | A file's base version | read |  |  |

**View types**

`system.files/rendition-viewer`, `system.files/file-link`, `system.files/no-viewer`, `system.files/text-editor`, `system.files/trash`

**Menu items and keys**

- `system.explorer/context`: Open as Project… (`open-as-project`)
- View: Trash (`show-trash`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `system.files/storage` | workspace | any |  |
| `system.files/project` | mount | any |  |
| `system.files/content` | resource | any |  |
| `system.files/markdown` | resource | any |  |
| `runtime/content` | resource | any |  |
| `system.files/changes` | workspace | any |  |
| `runtime/projects` | workspace | any |  |
| `system.files/manifests` | workspace | any |  |
| `runtime/settings` | resource | any |  |
| `system.files/text` | resource | text/*, application/json | `text` |
| `system.files/text-editor` | resource | any | `editor` |
| `system.workbench/call-preview` | workspace | any |  |
| `system.workbench/call-preview` | workspace | any |  |
| `system.workbench/call-preview` | workspace | any |  |
| `system.workbench/call-preview` | workspace | any |  |
| `system.files/storage-type` | workspace | any |  |
| `system.files/storage-type` | workspace | any |  |
| `system.files/storage-type` | workspace | any |  |
| `system.files/storage-type` | workspace | any |  |
| `system.files/storage-type` | workspace | any |  |
| `system.workbench/findable` | workspace | any |  |
| `system.workbench/findable` | workspace | any |  |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `system.files/confirm-delete` | `true` | Confirm delete (boolean, group `files`) |
| `system.files/associations` | `""` | Editor associations (string, group `files.editors`) |
| `system.files/markdown-editor` | `"org.statewalker.portable-text/editor"` | Markdown editor (choice, group `files.editors`) |
| `system.files/scan-interval` | `2000` | no |
| `system.files/project-depth` | `4` | no |

**Default path rules**

- `resource://**/.statewalker-trash`: hidden

**Halves**

- Server part (its fragment instance): `rpc`, `poll`, `unwatch`, `reopen`, `histories`, `adopt`, `wakeForTrash`, `alarm`, `export`, `import`.
- Client half (`client.ts`): the components `CodeEditor`, `FileDownload`.

**Requires**

`system.l10n/api` (adapter), `runtime/settings` (adapter), `runtime/views` (adapter), `system.workbench/api` (adapter)
<!-- provides:end -->

- Adapters (`@statewalker/system.files/api`): `ProjectFiles` (a Mount's `FilesApi`, each call travelling to the fragment's instance; `entries` lists a folder soon, without the sizes its storage takes long to tell), `FileContent` (a resource's text and bytes; a write marks it changed), `FileSelection` (the point the explorer provides), `FileMoves` (a point too: a fragment that provides it on the workspace hears of each file a member's command renames or moves as soon as it did (`moved`) and once the command moved its last (`settled`), and acts as that member; the notes update their links with it); it also provides the runtime's `Content` per resource, and the view `Text` (`resource+text://…`). `Picture` (`resource+picture://…`) is the view of a file drawn as an SVG picture, for a page built without the page's own viewers; a fragment provides it with the `extensions` of its files.
- A folder of the person's computer (the backends `page-local` and `local`): a browser lets no page write in a `.git` there, so the `.git`s made through the platform are kept in the fragment's instance, by the picked folder and whatever Mount shows it, and laid over its files (`src/kept-git.ts`; `ProjectFiles.keepsGit`). Every operation finds them in their folders: a rename, the trash, a path rule, a move to another storage, an export of the runtime. Programs on the computer do not see them, and one whose folder was renamed or removed there is not shown. A folder with a `.git` that a program on the computer made is not renamed, moved or deleted to the trash: the browser can't take the `.git` along, and the command says so. Unmounting the folder leaves them in the workspace, and they are there again when it is mounted again, under any name. A browser that forgot the folder (its data was erased, or it is another browser) takes it for a new one: `mount-storage` and `configure-mount` then look for kept histories whose files are in the folder and offer to copy them to it (a call that gives its `values` is only told of them).
- A file's content as a document: the adapter `MarkdownAdapter` (a resource's, chosen by its MIME type or extension) gives a `ContentDocument`: its sections, each with its place in the file (lines, a page, a second of a recording, a sheet, a slide), and the Portable Text blocks or the Markdown of one section or of all. The same content gives the same sections, blocks and keys. Fragments provide it for the types they know; any other file is read here as text, code in a fence with a section for each function, class or type at its top level (its key is the name), except one whose name says that it holds none (a picture, a film, an archive), which is not opened. A file that can't be read throws `Unreadable` with its reason (`not-text`, `too-large`, `damaged`, `protected`). It only reads: to change a Markdown file, edit its source. The command `read-document` answers a document's Markdown, cut at 100,000 characters, with the list of its first 1,000 sections. It reads the file as its caller may, and no file of more than 8 MB is read as text, nor Markdown of more than 100,000 lines.
- Changing a document that is no text: the adapter `DocumentEditor` (a resource's, by its extension) takes a file's bytes and a list of `DocumentEdit`s and gives the new bytes, with each changed place before and after; `make`, where it has one, gives the bytes of a new file from Markdown, in the look asked for where its type has one (`DocumentLook`: a PDF's paper and table of contents, chapters on new pages) (a type may have one of them alone: a CSV file is changed, a report may only be made). The commands `edit-document` and `new-document` read and write the file as their caller may. The edits of a call are made in their order, all of them or none, at most 100; the calls on one file wait for each other. A version is kept first where something keeps versions of the file, and the call fails when it should be kept and can't. A file that changed while its edits were made is not written. A Markdown text's pictures are read as the caller, from an address relative to the document, a `resource://` URI or a `data:` one. `stale` says how many formulas of a workbook lost their results, for the program that opens it to work out again. A text file is changed with `write` or `edit`. The person asked to allow an agent's call sees the words before and after, and what else goes with them, such as a picture (`CallPreview` of `system.workbench`).
- `./project-paths`: the files of every project by their paths, as a command's caller may see them (`projectPaths(ctx)`), for a command that agents run too: `find-files` is not exposed to them.
- `./addresses`: how a link in one file of a project names another (`hrefTo`, `pathOf`, `splitHref`, `addressOf`), a note's name (`isNote`, `nameOfNote`), and a section's heading by its key (`headingAt`, `sectionKeys`).
- `./content`, for the fragments that provide a `MarkdownAdapter`: `documentOf` (a document made of its sections), `markdownDocument`, `textDocument`, `blocksToMarkdown`, `decodeText` (UTF-8, UTF-16, Windows-1252; at most 2 million characters), `readBytes` (a file's bytes, refused before they are read when there are too many), `sectionKeys`, `neverText` (whether a file's name says that it holds no text), `Unreadable`.
- The file commands: without a `uri`, a command acts on the `FileSelection`; an answer a dialog would ask (a name, Copy or Move, what to do on a clash) can be passed as an argument. A name that can't be used is asked again with the reason. The names a folder has already are asked about once for all of them; an entry that fails leaves the others to go on, and the answer lists it in `failed`; a file is replaced only once its copy is complete. The reading and writing commands, the projects and the changes are exposed to agents and MCP.
- `edit` replaces exact texts of a text file and leaves the rest as it is, byte for byte. Its edits are all made, in their order, or none: a text that is not there, or is there more than once without `all`, changes nothing, and the error says which edit it was. An agent changes a part of a file with it, rather than writing the whole file again.
- Kinds of storage (`StorageTypes`, `StorageType`): what a person can mount in any folder. A fragment provides one per kind, with the parameters its form asks for (`text`, `password`, `checkbox`, `select`, `folder`), and the storage spec the answers make (`toSpec`, `fromSpec`). It is offered where the host has its backend. This fragment brings memory, the browser's storage, a folder of the computer, the runtime's database and a folder of the server (a keeper's alone, in their own applications). `mount-storage` and `configure-mount` show the form, or take `values`; what is wrong with an answer is said in the form, which keeps what was typed. A password goes to the person's vault first: a kind only gets its `vault:` reference, no form shows it again, and another store or account (an `identity` parameter changed) asks for it again. `unmount` forgets the mount's secrets. A storage that does not answer stays mounted, its reason in `status`; `reconnect` drops what was kept of it and opens it anew.
- The change stream `ProjectChanges`: batches of resource URIs (`ChangeBatch`, origin `runtime` or `outside`); the command `changes` reads them since a `seq`. Writes inside the runtime feed it at once (one batch per microtask). Changes from outside arrive while a storage is open (`open(uri)`, or the command `watch`), from the host's watcher of its backend (`fs.watch` on Node, `FileSystemObserver` in a browser), else from a scan by size and modification time every `system.files/scan-interval` ms (storages a page holds are scanned through the page). An echo of the runtime's own write is dropped. Each reader gets only the URIs its caller sees; `version(uri)` is the seq of the last batch under a folder.
- Projects (core.sdk's `Projects` adapter and `Project` handles): a folder holding `.project/manifest.json` (`MANIFEST`: name, natures, fragments, builders, output, settings) anywhere in the composite file system. Each Mount is scanned when first asked, down to `system.files/project-depth` levels, never inside a project, never into dot folders or `node_modules`; the result is cached, published to the workspace (`project://<name>`), and scanned again when a change touches a `.project` folder or anything outside the projects found. The runtime configuration may declare projects (`projects: [{ path, … }]`): they exist without a manifest, and their fields win over it. A caller gets only the projects whose folders they see, and no manifest they may not read; nothing in a manifest is read as access. `open-as-project` ("Open as Project…" on the explorer's folders) writes the manifest, asking the name; it is refused inside a project or over one. `ProjectManifests` (`update(uri, change, { caller })`) is how a fragment changes a manifest for a caller who may write it: one change at a time, the other fields as they were, and nothing written over a manifest that is not a JSON object.
- Natures (`Nature`, `NatureSpec`, `ProjectListing`): fragments contribute them with `provide(Nature, { level: "workspace", create: () => ({ id, title, fragments, detect }) })`. `detect` is synchronous over the project's files (three levels, 2000 paths), its result kept for the project's change version. The declaration and the manifest turn natures on or off; `SetNatures` writes the manifest's (each on, off, or `null`: the files decide again), and refuses a project whose declaration names its natures. The fragments a project's natures and manifest ask for, when the runtime lacks them, are its `missing`: `projects` and `project-of` propose them to the owner, never install them. `natures` lists the natures and, for a folder, those detected.
- What other fragments know about files. Any number of fragments provide `FileProgress`, `FileStatus`, `FileFields`, `FileMarks` and `FilePreview` (each a `FileInfoSource`: `read(uris, { caller })` answers for many files at once, for the member who asks) and `FileActions` (`offer(uris, { caller })`: the actions on those files together), all at the workspace level. The command `info` asks every source about up to 500 files and merges the answers, previews only when asked for `detailed` (a preview names an image, or a file whose MIME type a client half draws thumbnails of), the heaviest status first (`SEVERITIES`: error, conflict, warning, changed, ok); `actions-for` gathers the actions. A mark is a lasting property of a file, such as a tie to another folder: an icon that opens a box of lines and buttons; what a person has to act on is a status instead. A mark may have a `text` shown beside its icon ("main ↑2"); a status a `sign` of one to three characters shown instead of its word ("M") and a `tone` (`added`, `modified`, `conflict`, `ignored`), the colour of the sign and of the file's name; an action names the `group` of the context menu it stands in (`open`, `new`, `clipboard`, `change`, `transfer`, `versions`, `project`, `about`) and may have a `submenu` it is under. Both answer only for the files their caller sees. A source is told `detailed` too, and leaves out of a list what takes reading a whole file. One that fails, or takes more than 5 seconds, is logged and left out. A source is created for each question, so what it keeps lives outside it. It publishes `FileInfoChanged` when its answers change for another reason than a change of the files.
- Project settings: every resource in a Project gets its manifest's `settings` (a declaration's win over them) as the `project` scope, narrowest of all. Delete reads `confirm-delete` for its first target.
- View types: the fallback text editor (drawn by `CodeEditor`, Mod-S runs `save`); a page with Download for a file that is no text and that no other editor takes; and the read-only rendition viewer.
- `./cells`: the live cells of a note, drawn in a Markdown preview by whichever fragment runs them: it gives how with `provideCells`, and the preview asks `cellsDrawer`, which answers undefined where none does. It also reads what a code block says of its cell: pinned (`echo`), hidden.
- `./diagrams`: the diagrams of a note, drawn by whichever client half knows how (`provideDiagrams`, `diagramsDrawer`).
- `./code-help`: completions, types and problems for code that stands inside another file (a block of a note), given by the client half that knows the language (`provideCodeHelp`) and asked for by the editor of that code (`codeHelp`).
- `BuiltPage` gives, for a file that a project's build makes a page of, the call whose view is that page (`callOf(uri)`), which an editor shows in a slot beside the text; nothing for any other file. The previewer provides it.
- `FileBaseline` (a `FileInfoSource` of texts) gives the text a file is compared with while it is edited, the last commit's say; the command `baseline` answers the first source's that has one.
- `./baseline`: for an editor's view type, `baseMayMove` (among its `on`) and `newBase` (in its `load`), so that its page asks for the base version again after a commit.
- `./code-editor`: `createCodeEditor`, `codeAppearance` (the same look for a view that only shows code), `languageOf`, `EditorLanguage`, `CodeEditor` (CodeMirror 6 with a syntax mode per language, each loaded on first use, and a theme from the shadcn tokens), for the editing fragments' client halves. Its `outline` option hears the text's outline, read from its syntax as it is typed: Markdown's headings, the declarations of JavaScript and TypeScript, JSON's keys, a stylesheet's rules, the elements of HTML and XML (the first 2000). Its `tools` option hears the editor's tools for the page's toolbox and menus (Save, Undo, Redo, Find…, Go to Line…, Fold All, Unfold All), and `more` adds an editing fragment's own; `acts` adds tools that run on the editor, each with its key and its menu item. The page's status bar shows the line, the column and the language, and `status` adds to it. Its `places` option hears how to go to a line. Its `baseline` option (`baselineOf(context, uri)`) gives the file's base version: bars beside the numbers mark the lines added, changed and removed since, as they are typed, and `rebase()` asks for it again. Its `state` option (`context.state`) keeps the selection, the first line in sight, the folds and what can be undone for an editor drawn again.
- `./language-server`: `languageServer`, which gives `createCodeEditor` its extensions, menu items and status from any server of the Language Server Protocol, by CodeMirror's own client (`@codemirror/lsp-client`): completions, problems, the type under the pointer, help with a call's parameters, definitions, references, a new name and formatting. A server is a `Transport`, something messages are sent to and come from:
  - `commandTransport(capabilities, ask)` makes one of a fragment's command that answers one request about one text. The texts being edited stay in the page, so nothing is lost when the runtime sleeps, and each answer is by the caller's rights. `org.statewalker.typescript` works so.
  - A server that keeps the open files itself, behind a WebSocket or a worker's port, is a `Transport` of its own. After a lost connection the editor has no help until the file is opened again.
  - Not there: quick fixes, documentation fetched for the chosen completion (a server gives it with the list), and a new name in files other than the one edited, unless the fragment gives `rename`.
  - What a server says in Markdown is cleaned: no links, pictures, scripts, or classes of the page.
- `./breakpoints`: the lines marked in the code files, kept in this browser per runtime (`breakpointsOf`, `setBreakpoints`, `toggleBreakpoint`, `onBreakpoints`), and `./breakpoint-gutter`, the CodeMirror gutter that shows and sets them; the marks follow their lines as the text is edited.
- Delete takes a file with its folder once, goes on after one that can't be deleted and answers it in `failed`. It refuses a storage's root before it asks. When another fragment says that other files go too (the point `FileDeletes`, on the workspace), the question names them.

## Requires

- `@statewalker/core.sdk` (`./a2ui`: surfaces; `./client`: `draftText`), `@statewalker/core.sdk/access` (path access).
- `@statewalker/system.l10n` (`L10n`) and `@statewalker/system.workbench` (`Workbench`, for its dialogs); the runtime's `Settings` and `Views`.
- `@portabletext/markdown`, and its parser `markdown-it` for the headings, for `./content` alone: the runtime half does not load it.
- `@statewalker/webrun-files`, `webrun-files-composite`, `webrun-files-rpc` (the storage, served from its instance); `@codemirror/*` and `@lezer/highlight` for the editor.
- The storage backends come from the hosts (`node`, `opfs`, `local`) and from `system.s3`.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import files from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import { Changes, ReadFile, WriteFile } from "@statewalker/system.files/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

const app = await testApplication([l10n, workbench, withServer(files, filesServer)]);
const { seq } = await app.run(Changes, {});
await app.run(WriteFile, { uri: "resource://notes/a.md", text: "# A" }); // { uri, size: 3 }
await app.run(ReadFile, { uri: "resource://notes/a.md" }); // { text: "# A", mimeType: "text/markdown", … }
await app.run(Changes, { since: seq }); // { batches: [{ origin: "runtime", uris: ["resource://notes/a.md"] }], … }
```

Every application includes it by listing `system.files` in `Application.fragments`. Inside a fragment, read a resource with `workspace.resource(uri).require(FileContent).text()`; an editing fragment's client half imports `@statewalker/system.files/code-editor`.

A fragment offers a new kind of storage, whose backend its hosts register (`registerFilesBackend`), by describing it:

```ts
provide(StorageTypes, {
  level: "workspace",
  create: () => ({
    id: "team-drive",
    title: "Team Drive",
    icon: "cloud",
    backend: "team-drive",
    parameters: [
      { name: "account", label: "Account", required: true, identity: true },
      { name: "key", label: "Key", type: "password", required: true },
    ],
    toSpec: ({ account, key }) => ({ backend: "team-drive", account, key }),
    fromSpec: ({ account, key }) => ({ account: String(account), key: String(key) }),
    describe: ({ account }) => `team drive: ${account}`,
  }),
});
```

A storage the fragment serves itself, with no backend on the hosts, has `open(mount)`, which returns the `FilesApi` of the mount of that name. One that shows folders the runtime already has declares them in its mount (`shows`, `ShownFolders` of `@statewalker/core.sdk`): it is read-only, its readers are those of the folders, and it is unmounted with them. The versions of `org.statewalker.git` are such folders.

A fragment tells what it knows about files by providing a source:

```ts
provide(FileStatus, {
  level: "workspace",
  create: () => ({
    read: async (uris) =>
      Object.fromEntries(
        uris
          .filter((uri) => uri.endsWith(".tmp"))
          .map((uri) => [uri, [{ severity: "warning", word: "Temporary", text: "It is removed on exit." }]]),
      ),
  }),
});
```

## Test

`tests/app.ts` is the fragment's test application: `system.files` and what it requires on the in-process Node host, driven through the runtime's commands, as the owner or through the edge as a member.

- `tests/kept-git.test.ts`: a picked folder with its kept `.git`s: every operation leaves what one storage would; a `.git` of the folder's own; one whose folder is gone; a history copied for a folder that is picked anew.
- `tests/storages.test.ts`: the kinds of storage offered; one mounted in any folder with values or through its form, asked again with what is wrong; its secret in the vault alone; its configuration changed; Reconnect.
- `tests/changes.test.ts`: a runtime write reported at once; an outside write to a `node` storage from `fs.watch`; a storage without a watcher scanned while open and not after; each caller's changes filtered by their path rules.
- `tests/projects.test.ts`: projects across Mounts within the depth, never nested; the cache following runtime and outside writes; declared projects; what a member sees, and that a manifest grants nothing; open as project.
- `tests/natures.test.ts`: natures detected by two test fragments' detectors and their fragment proposed, not installed; a detection kept for the change version; the manifest turning natures on and off; the natures offered for a folder, from what the caller sees; natures set, turned off and left to the files again, and whose are not set.
- `tests/settings.test.ts`: the manifest's and a declaration's settings as the project scope; Delete without a dialog in a project that turns confirmation off.
- `tests/move-refused.test.ts`: a folder holding an entry the caller may not write (hidden or read-only) is neither moved nor copied to another project.
- `tests/file-info.test.ts`: every source's answers merged, the heaviest status first; a file hidden from the caller neither asked about nor told of; a source that fails or never answers left out; the actions on several files together.
- `tests/files.test.ts`: the fragment and its api, commands under its id, its client half in the package.
- `tests/content.test.ts`: the sections, blocks and Markdown of notes, prose and code; `read-document` with a fragment's own adapter, and its refusals.
- `tests/outline.test.ts` (jsdom): what an outline lists in each language, and that it follows typing and the cursor.
- `tests/code-editor.test.ts` (jsdom): a file's language; remote text applied, typing reported; an editing fragment's own extensions; its tools, told again as there is something to undo; going to a line, asked before the text came too; the lines that differ from the base version marked.
- `tests/language-server.test.ts` (jsdom): the editor with VS Code's JSON language server on the protocol's reference implementation: problems, changes sent one by one, completions, formatting, a definition, a new name; a server made of a function; what a server says, cleaned.
- `tests/editor-state.test.ts` (jsdom): an editor drawn again has its selection, folds and undo; a text that changed meanwhile keeps its own.

The operations in a whole application run in `apps/files/tests` (`editors.test.ts`, `mounts.test.ts`, `resource-views.test.ts`, `access.test.ts`). All on Node: `pnpm test`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Core fragments**, layer 5 of 7: the fragments every application runs: files, explorer, workbench, languages, S3, peers.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.assistant`](../org.statewalker.assistant), [`org.statewalker.build`](../org.statewalker.build), [`org.statewalker.build-astro`](../org.statewalker.build-astro), [`org.statewalker.build-bundle`](../org.statewalker.build-bundle), [`org.statewalker.build-fragment`](../org.statewalker.build-fragment), [`org.statewalker.build-modules`](../org.statewalker.build-modules), [`org.statewalker.build-notebooks`](../org.statewalker.build-notebooks), [`org.statewalker.build-tests`](../org.statewalker.build-tests), [`org.statewalker.charts`](../org.statewalker.charts), [`org.statewalker.chat`](../org.statewalker.chat), [`org.statewalker.collections`](../org.statewalker.collections), [`org.statewalker.compare`](../org.statewalker.compare), [`org.statewalker.deploy`](../org.statewalker.deploy), [`org.statewalker.developer`](../org.statewalker.developer), [`org.statewalker.doc-versions`](../org.statewalker.doc-versions), [`org.statewalker.document-tools`](../org.statewalker.document-tools), [`org.statewalker.drawing`](../org.statewalker.drawing), [`org.statewalker.extractions`](../org.statewalker.extractions), [`org.statewalker.file-sync`](../org.statewalker.file-sync), [`org.statewalker.floor-plan`](../org.statewalker.floor-plan), [`org.statewalker.folder-sync`](../org.statewalker.folder-sync), [`org.statewalker.geo-layers`](../org.statewalker.geo-layers), [`org.statewalker.git`](../org.statewalker.git), [`org.statewalker.image`](../org.statewalker.image), [`org.statewalker.image-tools`](../org.statewalker.image-tools), [`org.statewalker.javascript`](../org.statewalker.javascript), [`org.statewalker.maps`](../org.statewalker.maps), [`org.statewalker.markdown`](../org.statewalker.markdown), [`org.statewalker.notes`](../org.statewalker.notes), [`org.statewalker.notes-export`](../org.statewalker.notes-export), [`org.statewalker.ocr`](../org.statewalker.ocr), [`org.statewalker.office`](../org.statewalker.office), [`org.statewalker.pdf`](../org.statewalker.pdf), [`org.statewalker.pdf-tools`](../org.statewalker.pdf-tools), [`org.statewalker.portable-text`](../org.statewalker.portable-text), [`org.statewalker.preview`](../org.statewalker.preview), [`org.statewalker.reports`](../org.statewalker.reports), [`org.statewalker.scripts`](../org.statewalker.scripts), [`org.statewalker.search`](../org.statewalker.search), [`org.statewalker.sites`](../org.statewalker.sites), [`org.statewalker.sql-pages`](../org.statewalker.sql-pages), [`org.statewalker.sql-tables`](../org.statewalker.sql-tables), [`org.statewalker.summaries`](../org.statewalker.summaries), [`org.statewalker.svg`](../org.statewalker.svg), [`org.statewalker.transcripts`](../org.statewalker.transcripts), [`org.statewalker.translate`](../org.statewalker.translate), [`org.statewalker.typescript`](../org.statewalker.typescript), [`org.statewalker.web-pages`](../org.statewalker.web-pages), [`org.statewalker.wiki`](../org.statewalker.wiki), [`org.statewalker.workers`](../org.statewalker.workers), [`system.agents`](../system.agents), [`system.explorer`](../system.explorer), [`system.fragments`](../system.fragments), [`system.jobs`](../system.jobs), [`system.s3`](../system.s3), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/file-sync`](../../apps/file-sync), [`apps/files`](../../apps/files), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/notes`](../../apps/notes), [`apps/peershare`](../../apps/peershare), [`apps/research`](../../apps/research), [`apps/sandbox`](../../apps/sandbox).
<!-- layer:end -->
