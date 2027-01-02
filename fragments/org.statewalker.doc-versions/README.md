# @statewalker/fragment.doc-versions

Version history for office documents: save versions of a `.docx`, `.odt` or other ZIP-based document, list them, compare two versions part by part with a text diff, and rebuild or restore any of them. The versions are kept in the fragment's own hidden repository, never in the project's files or its `.git`.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.doc-versions/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `save` | Versions: Save a Version | write | agent, mcp | `no-format`, `no-file`, `not-a-document` |
| `versions` | Versions: List | read | agent, mcp | `no-format` |
| `name` | Versions: Name a Version | write | agent, mcp | `no-format`, `unknown-version` |
| `parts` | Versions: Parts | read | agent, mcp | `no-format`, `no-file`, `not-a-document`, `unknown-version` |
| `compare` | Versions: Compare | read | agent, mcp | `no-format`, `no-file`, `not-a-document`, `unknown-version` |
| `reconstruct` | Versions: Reconstruct | write | agent, mcp | `no-format`, `unknown-version`, `bad-target`, `exists` |
| `download` | Versions: Download | read |  | `no-format`, `unknown-version` |
| `restore` | Versions: Restore | write | agent, mcp | `no-format`, `unknown-version`, `unreadable`, `busy` |
| `show` | Versions… | read |  | `no-format`, `no-selection` |
| `refresh` | Versions: Refresh | read |  |  |
| `beside` | Versions: Compare side by side | read |  | `no-format`, `unknown-version` |

**View types**

`org.statewalker.doc-versions/versions`

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.doc-versions/storage` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |
| `system.files/file-fields` | workspace | any |  |
| `system.files/file-status` | workspace | any |  |
| `system.files/file-actions` | workspace | any |  |
| `system.files/moves` | workspace | any |  |
| `org.statewalker.compare/version-source` | workspace | any |  |
| `org.statewalker.doc-versions/format` | resource | application/vnd.openxmlformats-officedocument.wordprocessingml.document, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/vnd.openxmlformats-officedocument.presentationml.presentation, ..docx, ..xlsx, ..pptx, ..docm, ..xlsm, ..pptm |  |
| `org.statewalker.doc-versions/format` | resource | application/vnd.oasis.opendocument.text, application/vnd.oasis.opendocument.spreadsheet, application/vnd.oasis.opendocument.presentation, application/vnd.oasis.opendocument.graphics, ..odt, ..ods, ..odp, ..odg |  |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `org.statewalker.doc-versions/auto` | `true` | A version on every change (boolean, group `doc-versions`) |
| `org.statewalker.doc-versions/keep` | `"100"` | Versions kept (choice, group `doc-versions`) |

**Halves**

- Server part (its fragment instance): `has`, `versions`, `parts`, `read`, `write`, `save`, `name`, `move`, `diff`.
- Client half (`../client/client.tsx`): the components `DocVersionsPanel`.

**Requires**

`system.l10n/api` (adapter), `system.files/project` (adapter), `runtime/views` (adapter)
<!-- provides:end -->

- Formats: the adapter `DocumentFormat` (`./api`: `decompose(bytes) -> parts`, `reconstruct(parts) -> bytes`), provided at the resource level by MIME type or extension and picked by priority, so another fragment adds a format by providing it. Shipped: OOXML (`.docx`, `.xlsx`, `.pptx`, `.docm`, `.xlsm`, `.pptm`) and ODF (`.odt`, `.ods`, `.odp`, `.odg`), on fflate, which runs on every host. A rebuilt archive is deterministic (every entry's time fixed), ODF's `mimetype` first and stored, OOXML's `[Content_Types].xml` first.
- Untrusted archives: what a document's ZIP directory says of sizes is not believed: its parts are counted as they unpack (`LIMITS`: at most 4,000 parts in 500 folders, 64 MB a part, 100 MB in all, 5 seconds; parts that share their packed bytes are refused), with the reader of archives of `org.statewalker.compare`. A part's name must be a plain relative path (no leading `/`, no `\`, no `.`, `..`, `.git` or empty segment, at most 1000 characters and 32 folders), no two names may collide once normalised (Unicode NFC and case-folded), and no part may also be a folder of other parts. A refused document is refused whole, records no version, and the refusal names none of its parts.
- Versions: a bare repository per document in the instance's own `sqlite` storage, its git directory named by the document's URI, written in git's own layout by webrun-vcs (the git CLI reads it). A version is a commit whose tree is the parts at their paths: a part unchanged between versions is one blob. Each version is its own ref, `refs/versions/<number>` (1 the first), its commit without a parent, and `refs/heads/versions` (HEAD) is the newest. A version's name is an annotated tag, `refs/names/<number>`. A document keeps its named versions and its newest `keep` versions (setting `org.statewalker.doc-versions/keep`); an older one's ref is removed and what no kept version holds is pruned, while every kept version keeps its id and number. The parts are derived state: the user's `.git` keeps tracking the document as one file.
- Two halves: the server part (`src/server.ts`) keeps the repositories and does all the work of webrun-vcs. The runtime half (`src/repository.ts`, `src/commands.ts`) decides each caller's access, takes a document apart and puts it together again. It names parts by their blob ids, so it sends only those the repository does not have, in calls of at most 8 MB. The server part knows no caller; it is reached as the runtime, through the fragment's own adapter alone.
- The commands name the document by `uri`; all but `download` are exposed to agents and MCP:
  - `save` (`message`) records the file as a new version; `taken` is false, with the newest version's id, when the parts did not change.
  - `name` names a version, or takes its name away; `save` takes a name too.
  - `versions` lists them, the newest first, numbered from 1, with their name, author, time and how each came to be (`kind`); `changed` says the file differs from the newest, `unreadable` that there is a file and it cannot be taken apart now.
  - `parts` lists a version's parts, or the file's as it is now (path, size, blob id).
  - `compare` (`from`, `to` or the file as it is now) answers the parts added, removed and modified with their sizes; `path` adds that part's change as unified diff text, an XML part with a line break before each tag so a changed paragraph is one changed line; a part of more than 1 MB or 40,000 lines only says that it differs.
  - `reconstruct` rebuilds a version as a document at `to`, by default beside it as `report (v3).docx`; `to` is a path beside the document or a URI in its own Mount, never `..`, `.`, `\`, an empty segment, an absolute path or another Mount; a file there is not overwritten.
  - `restore` puts the document back as a version holds it, first saving the present state as `before`, so restoring that undoes it; the history stays linear.
  - `download` (a version rebuilt, its name and base64) is for pages.
- Versions from `ProjectChanges`: a document that has versions gets a new one ("Changed") once a burst of changes to its file is over (500 ms after the last), unless the setting `org.statewalker.doc-versions/auto` is off. The fragment's own writes (a restore, a reconstruct) take none, so nothing loops; nor does a change that leaves the parts as the newest version has them. The stream is followed from the first time the fragment is used in a workspace while its runtime is awake; a change made before that is what `versions` reports as `changed`.
- Side by side: a `VersionSource` of `org.statewalker.compare` (a version put together again, refused while it holds a part hidden from the caller). With that fragment in the application, the versions view compares two versions, or one with the document now, by their texts.
- Access, per caller: every command is decided at the document's URI (read for `versions`, `parts`, `compare`, `download`; write for `save`, `restore`; `reconstruct` reads the document and writes at `to`), so a hidden document answers 404 and names nothing. A part is decided at `<document URI>/<part path>`, so a path rule can hide one (`resource://p/report.docx/word/media`): hidden parts are left out of `parts`, `compare` and `changed`, their diff is a 404, and a version holding one is never rebuilt for that caller (`reconstruct`, `download`, `restore`: 403, naming no part). An agent gets its user's access narrowed by the rules for agents, never more. A member who may read a document sees all of its kept versions, including those from before they were given access: access is the document's now, not each version's then.
- The versions view: `show` (`{ uri? }`, the explorer's selection by default) opens the caller's own view of a document, `versionsView(user, uri)`, served to that member alone. Its data (the versions, `changed`, what the member may do) is read as the member through the commands, by `show`, by `refresh` and by every action (save, name, copy, restore); a refusal shows as `error`. Reading it again (`refresh`) and comparing (`beside`) are commands, as a member who may only read runs no action of a view. When its document changes, or a version is saved or named, the view is marked `stale` and the panel reads it again as its member, as it does when the view comes back without its data after a restart; what the view itself fills in is no change.
- In the explorer (`system.files`' `FileFields`, `FileStatus` and `FileActions`): a document's details say its newest version, with its name, and whether the file differs from it, as far as the member sees its parts; Versions… is offered on one document, and Save a version to those who may write it. The Office viewers show both in their "…" menu. Lists are told nothing: it takes reading whole documents.
- The client half draws the panel (`DocVersionsPanel`) for people who never met git: no part, diff or id. A list of versions by name or number, with the date, the author and how each came to be; a field to save one, with a name. A click compares a version with the document as it is now. The "…" menu of each compares it with the one before or with any other, names it, saves a copy beside the document, downloads it, and restores it (asked first). The views' tab (title "Versions: <name>", icon `history`) is the view type's. Each command declares its output and its errors (`no-format`, `no-file`, `not-a-document`, `unknown-version`, `bad-target`, `exists`, `unreadable`, `busy`, `no-selection`). Its texts, menu item and settings are translated by the sidecar `org.statewalker.doc-versions.l10n` (de, fr, ru).
- No resource view of the parts: a view has no caller, so a rendition could not leave out a part hidden from the one who opens it. The decomposition is an adapter.
- The versions follow a document that is renamed or moved, alone or with its folder. Saving a version, and restoring one, first saves the document's own unsaved edits. **Save a Version…** asks for a name.

## Requires

- `@statewalker/system.files` (`ProjectFiles`, `FileContent`, `ProjectChanges`, `FileSelection`), `@statewalker/system.l10n` (`L10n`), the runtime's `Views`.
- `@statewalker/core.sdk`, `@statewalker/core.sdk/access` (`AuthError`), webrun-vcs in the server part (`@statewalker/vcs-core`, `@statewalker/vcs-store-files`, `@statewalker/vcs-commands` for its `DiffFormatter`), `@statewalker/vcs-utils` for a part's SHA-1, `fflate`.
- For the client half: `@statewalker/core.shell.browser` (`useModel`, `runOn`), `@statewalker/core.ui.view-shadcn`, React.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import versions from "@statewalker/fragment.doc-versions";
import { server as versionsServer } from "@statewalker/fragment.doc-versions/server";
import { CompareVersions, SaveVersion } from "@statewalker/fragment.doc-versions/api";
import files from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import { WriteFile } from "@statewalker/system.files/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { strToU8, zipSync } from "fflate";

const docx = (text: string) =>
  Buffer.from(zipSync({ "[Content_Types].xml": strToU8("<Types/>"), "word/document.xml": strToU8(`<w:t>${text}</w:t>`) })).toString("base64");
const app = await testApplication([
  l10n,
  workbench,
  withServer(files, filesServer),
  withServer(versions, versionsServer),
]);
const uri = "resource://notes/report.docx";
await app.run(WriteFile, { uri, base64: docx("Hello") });
const v1 = await app.run(SaveVersion, { uri, message: "First" }); // { id: "b1eb…", number: 1, taken: true }
await app.run(WriteFile, { uri, base64: docx("Hello again") });
await app.run(CompareVersions, { uri, from: v1.id });
// { changes: [{ path: "word/document.xml", change: "modified", before: 16, after: 22 }] }
```

An application includes it by listing `org.statewalker.doc-versions` in `Application.fragments`, beside `system.files`. Another fragment adds a format with `provide(DocumentFormat, { level: "resource", extensions: [".epub"], create: () => format })`.

## Test

`tests/app.ts` is the fragment's test application: this fragment, `system.l10n`, `system.workbench` and `system.files` in the Node host, driven through the edge as alice (the owner), bob (an editor), carol (a viewer) and their agents; its `disk()` keeps the Durable Objects' storages across hosts.

- `tests/beside.test.ts`: a version's text and the document's now, as the compare fragment reads them; refused with a hidden part, and for an unknown version.
- `tests/formats.test.ts`: a .docx and an .odt in their parts and back, byte for byte, ODF's `mimetype` first and stored; a file that is no archive refused.
- `tests/zip-safety.test.ts`: zip bombs (too many parts, a part or the whole too large, sizes that lie, many parts of the same bytes) and zip slip (an absolute path, `..`, `\`, `.git`, a name twice, names equal once case-folded or NFC-normalised, a part that is also a folder) refused naming no part; a refused document records no version.
- `tests/versions.test.ts`: versions saved (none when nothing changed), listed, their parts, compared part by part with one part's diff, against the file now, reconstructed beside the document, at a path and downloaded, restored and the restore undone; an .odt; refusals; versions kept by a new host on the same storage; a reconstruct's target refused outside the document's project; a restore over a file that cannot be taken apart refused.
- `tests/halves.test.ts`: only the parts missing from the repository are sent, large ones in bounded calls and back byte for byte; a part too large to be compared; the runtime half carries none of webrun-vcs but its SHA-1.
- `tests/access.test.ts`: a viewer reads and may not write, an editor restores, a hidden document a 404 for every command, a hidden part left out and its versions never rebuilt, agents no more than their user.
- `tests/auto.test.ts`: one version for a burst of changes, none for a document without versions, none for the fragment's own restore and reconstruct, none with the setting off; `keep`: the newest kept with their ids and numbers, the older gone, the named kept for good.
- `tests/views.test.ts`: a member's view, theirs alone, filled as them, its actions as them (naming, copies, two versions side by side), going stale when the document changes, a document that can no longer be read, a viewer's write actions refused.
- `tests/file-info.test.ts`: what the explorer shows of a document with versions and offers on one, per member.
- `tests/client.test.tsx` (jsdom): the panel (the tab is the view type's); the versions with the labels given, a click and the menus, naming in place; a restore asks first; a reader is offered no change.
- `tests/workerd.test.ts`: the test application bundled as a Worker under `workerd serve`, Durable Objects on disk: versions saved, one by the change stream, compared and downloaded, kept across a restart, one restored, and an agent's 404.
- `tests/browser.test.ts`: the versions' code in a headless Chromium page over an in-memory FilesApi; the git CLI reads the same versions (`fsck --strict`). Chromium: `$CHROME`, else Chrome, else Playwright's own.
- `tests/l10n.test.ts`: the sidecar has every key in each language. `tests/contract.test.ts`: the fragment, its api and its formats.

`pnpm test`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`org.statewalker.compare`](../org.statewalker.compare), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.office`](../org.statewalker.office), [`org.statewalker.translate`](../org.statewalker.translate), [`apps/files`](../../apps/files), [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
