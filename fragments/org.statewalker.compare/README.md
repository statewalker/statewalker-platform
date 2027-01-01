# @statewalker/fragment.compare

Shows two versions of a file side by side, with what was added and removed marked. Text files are compared line by line with their language's colours; Word, Excel, PowerPoint and OpenDocument files by the text they hold. The versions come from the fragments that keep them, such as git's commits and a document's saved versions. Two or three folders are compared too, in one tree: every file says whether it is the same, changed, new, deleted or in conflict.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.compare/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `read` | Compare: Read a Version | read | agent, mcp | `unknown-source`, `unreadable` |
| `show` | Compare | read |  | `unknown-source`, `unreadable` |
| `folders` | Compare Folders: List the Files | read | agent, mcp | `not-a-folder`, `too-many` |
| `show-folders` | Compare Folders | read |  | `not-a-folder` |
| `compare-with` | Compare With… | read |  | `not-a-folder` |

**View types**

`org.statewalker.compare/comparison`, `org.statewalker.compare/folders`

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `system.files/file-actions` | workspace | any |  |

**Halves**

- Client half (`../client/client.tsx`): the components `FileComparison`, `FolderComparison`.

**Requires**

`system.files/content` (adapter), `system.l10n/api` (adapter), `system.files/project` (adapter), `runtime/views` (adapter), `system.workbench/api` (adapter)
<!-- provides:end -->

- The command `show` (`{ before, after }`) opens the caller's own comparison, the older version first. A side is `{ uri, source?, version?, label? }`: without a `source` and a `version`, the file as it is now. Both sides must be the caller's to read. With `page` (the shell's `PAGE`), the comparison comes to the front on that page when it is open already.
- The command `read` (`{ side }`) answers one side as text for the caller: `text` or `document` (an Office file's text), or why there is none: `absent` (the version has no such file), `binary`, `too-large` (over 2 million characters, or 32 MB unpacked, or a file made to take over 2 seconds to read). A text that is not UTF-8 is read as Windows-1252, and `encoding` says so.
- The adapter `VersionSource` (workspace level, many providers): a fragment that keeps versions gives its `id` and `read(uri, version, { caller })`, which answers the file's bytes in that version, or undefined when it had none. It checks what the caller may read.
- An Office document's text is a line per paragraph (Word, OpenDocument, a slide) or per cell (`B2: 12  (=A1*3)`), under a line per sheet, slide or part beside the body (`[comments]`, `[notes]`). Deleted text of tracked changes is left out. Two documents with the same text may still differ in formatting or images: the view says so. A row inserted in a sheet moves the cells under it, which then all show as changed. The older binary formats (`.doc`, `.xls`, `.ppt`) have no text here.
- The view is one per member and pair, in the centre. Its data names the two sides, never their text: the page asks for it as its member, and again when the file changes or its source tells of a change (`FileInfoChanged` of `system.files`: a commit, say). In a panel narrower than 640 px, and so on a phone, both versions are one text, what went above what came. Unchanged lines are folded; the number of changes and the arrows that go from one to the next are in the page's toolbox, and in the View menu. Its texts are in de, fr and ru (`org.statewalker.compare.l10n`).

**Folders**

- The command `show-folders` (`{ left, right, base? }`) opens the caller's comparison of folders on any storages. With a `base`, the version both come from, each file says what either side did to it since; without one, the right folder is the base. The explorer's menu offers it on two or three selected folders, and `compare-with` asks for the others on one.
- The view is one per member and set of folders. Which folder is the left one, the right one or the base can be changed in it. Filters show the files of one state, and folders with a change are open. A click on a file opens the comparison of the two versions that tell most: the base and the side that changed it, or both sides when each made its own change; its menu has the other pairs. It is read again when a file in the folders changes.
- A file is the same when its bytes are, whatever its times say. One changed on both sides is a conflict when git could not merge it: changes in different places are marked as mergeable instead. A file one side deleted and the other changed is a conflict, and so is a binary file, or one over 200 KB, that both changed. So is a file on one side where the other put new files in a folder of that name.
- `.git` and `node_modules` are never looked into. A file that only one of the folders has is left out when the `.gitignore` or `.projectignore` at the top of any of them names it, and the view counts those. Empty folders are not shown. More than 20,000 files are refused (`too-many`).
- The command `folders` answers the same as data: the files that differ, and how many are the same (`all` names those too). It reads for a few seconds at most: a file with no `state` was not compared yet, and is asked about again by its path (`paths`).
- `./overlay` has the comparison without the platform: `new OverlayFiles({ left, right, base })` is a read-only `FilesApi` over three others. It lists every file of any of them, deleted ones too, each entry with `compared`. A file both sides changed is read merged, with git's marks around what conflicts.

## Requires

- `@statewalker/system.files` (`FileContent`, `ProjectFiles`, and the code editor's look), `@statewalker/system.workbench` (`Workbench`, to come to the front) and `@statewalker/system.l10n` (`L10n`).
- `@statewalker/core.sdk`. The client half draws with `@codemirror/merge` and `@statewalker/core.ui.view-shadcn` in `@statewalker/core.shell.browser`'s tree; `fflate` unpacks the documents, `@statewalker/vcs-utils` merges texts as git does.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import compare from "@statewalker/fragment.compare";
import { Compare, ReadSide } from "@statewalker/fragment.compare/api";
import files from "@statewalker/system.files";
import { WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

const app = await testApplication([
  l10n,
  workbench,
  withServer(files, filesServer),
  compare,
], { owner: "alice" });
await app.run(WriteFile, { uri: "resource://notes/a.txt", text: "one\n" });
await app.run(WriteFile, { uri: "resource://notes/b.txt", text: "two\n" });
await app.run(ReadSide, { side: { uri: "resource://notes/a.txt" } }); // { kind: "text", text: "one\n" }
await app.run(Compare, {
  before: { uri: "resource://notes/a.txt" },
  after: { uri: "resource://notes/b.txt" },
}); // { surfaceId } of the comparison
```

An application includes it by listing `org.statewalker.compare` in its `Application.fragments`, and its `src` and `client` folders among its stylesheet's sources. `org.statewalker.git` and `org.statewalker.doc-versions` then offer it beside their own diffs.

## Test

- `tests/contract.test.ts`: the fragment's id is its api's `ID`; the client half it declares is in the package.
- `tests/office.test.ts`: the text of Word, Excel, PowerPoint and OpenDocument files; what has no text to compare says why; crafted archives and XML (tags never closed, false sizes, one part shown many times) are read once over or said to be too large.
- `tests/overlay.test.ts`: three folders as one FilesApi: each state, git's own merge, what is left out, the listing and the merged text.
- `tests/folders.test.ts`: folders on several storages through the commands, as members with and without a right to them; the explorer's menu; the view's roles.
- `tests/folders-client.test.tsx` (jsdom): the tree, its filters, the versions a file opens.
- `tests/client.test.tsx` (jsdom): both sides are read as the page's member and shown with their changes counted, and read again when the file changes; the same text, other line endings, no text, an absent file and a refusal are said.
- Its sources' own tests: `org.statewalker.git`'s `tests/compare.test.ts` and `org.statewalker.doc-versions`' `tests/beside.test.ts`, each side read as the member who asks.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.assistant`](../org.statewalker.assistant), [`org.statewalker.doc-versions`](../org.statewalker.doc-versions), [`org.statewalker.folder-sync`](../org.statewalker.folder-sync), [`org.statewalker.git`](../org.statewalker.git), [`org.statewalker.office`](../org.statewalker.office), [`org.statewalker.translate`](../org.statewalker.translate), [`org.statewalker.web-pages`](../org.statewalker.web-pages), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/file-sync`](../../apps/file-sync), [`apps/files`](../../apps/files), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/research`](../../apps/research).
<!-- layer:end -->
