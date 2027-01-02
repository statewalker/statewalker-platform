# @statewalker/fragment.folder-sync

Keeps two folders the same, both ways, whatever storages they are in: a folder of a disk and one of
an S3 bucket, or two folders of one storage. A change in either folder is copied to the other a
second later, and both are checked whole from time to time for changes made elsewhere. The files
explorer shows which folders are paired, how far a run is, and what needs a person's choice.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.folder-sync/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `pair` | Synchronize Two Folders | write | agent, mcp | `not-a-folder`, `read-only`, `paired`, `overlap`, `loop`, `readers` |
| `pair-with` | Synchronize With… | write |  | `not-a-folder`, `read-only`, `paired`, `overlap`, `loop`, `readers` |
| `unpair` | Stop Synchronizing | write | agent, mcp | `no-pair`, `read-only`, `nobody-to-ask` |
| `list` | List Synchronized Folders | read | agent, mcp |  |
| `sync` | Synchronize Now | write | agent, mcp | `no-pair`, `read-only` |
| `resolve` | Choose a Version | write | agent, mcp | `no-conflict`, `read-only`, `nobody-to-ask` |
| `settle-deleted` | Settle Deleted Files | write |  | `no-pair`, `read-only` |
| `show` | Synchronized Folders | read |  |  |

**View types**

`org.statewalker.folder-sync/pairs`

**Menu items and keys**

- View: Synchronized Folders (`show`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.folder-sync/store` | workspace | any |  |
| `system.files/deletes` | workspace | any |  |
| `system.files/file-marks` | workspace | any |  |
| `system.files/file-progress` | workspace | any |  |
| `system.files/file-status` | workspace | any |  |
| `system.files/file-actions` | workspace | any |  |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `org.statewalker.folder-sync/every` | `"15"` | Check whole folders for changes made elsewhere every (choice, group `org.statewalker.folder-sync`) |
| `org.statewalker.folder-sync/notify` | `"toast"` | Synchronized folders need a choice, or cannot be reached (choice, group `notifications`) |

**Halves**

- Server part (its fragment instance): `list`, `add`, `remove`, `looked`, `wake`, `rpc`, `alarm`.

**Requires**

`runtime/access` (adapter), `system.l10n/api` (adapter), `system.files/changes` (adapter), `system.files/project` (adapter), `runtime/views` (adapter), `system.workbench/api` (adapter)
<!-- provides:end -->

- **Pairing.** `pair-with` ("Synchronize With…" in a folder's menu) asks for a storage that can be written in and a folder
  in it, and makes that folder if it is missing. `pair` takes both folders; with two folders
  selected, the menu offers "Synchronize These Two Folders". A folder can be in several pairs. Refused:
  a folder and one inside it, two folders paired already, and pairs that would together copy a folder
  into itself without end. `unpair` ends a pair and leaves the files of both folders.
- **What is copied.** Files only on one side are copied to the other, and so is a file changed on
  one side since the last run. A file deleted on one side is deleted on the other, unless it changed
  there: then it comes back. Nothing is overwritten when both sides changed: the file is a conflict,
  and both versions stay until a person keeps one (`resolve`, in the file's menu and in the view).
- **Many files deleted at once** (all of them, at least five and half of the folder, two or more
  that leave a folder there and empty, or any whose folder cannot be read) stay in the
  other folder until a person says whether to delete them there or bring them back
  (`settle-deleted`). A storage that comes back empty never empties the other one.
- **What is left out.** Files and folders whose name starts with a dot, `node_modules`, what a
  `.projectignore` at the top of either folder matches, and empty folders. So are files that a path rule
  shows, or lets change, in one of the folders only: a copy never shows a file to more people.
- **In the explorer.** Both folders carry an icon that opens a box: the other folder's path, which
  selects it when chosen, when both were last checked, and Synchronize Now. A run shows its progress
  on both folders. Conflicts, files that could not be copied and storages that cannot be
  reached are badges.
- **The Synchronized Folders view** (`show`, in the View menu) lists the pairs with where each
  stands, and has the buttons for every choice.
- **Who may.** Pairing needs the right to change everything in both folders. A pair is shown to
  those who may read both of its folders, and changed by those who may change both. From then on a
  change by anyone who may write in one folder reaches the other.
- **In any application.** An application that lists the fragment, or installs it while it runs, has all of
  the above with nothing else to write: the explorer draws what the fragment tells it. Removing the
  fragment takes it all away and keeps the pairs for when it comes back.
- **The engine alone**: `openSync({ a, b, state })` from `./engine` keeps any two `FilesApi` the same,
  with what it knows kept in a third one. It needs nothing of the platform.
- Deleting a file in a synchronized folder deletes its copy too: the question before a delete names the copies (`FileDeletes` of system.files), of those that the person may see.

## Requires

- `system.files` for the storages, their changes and what the explorer asks about files,
  `system.explorer` to show the other folder, `system.workbench` for the dialog and the notifications,
  `system.l10n` for its texts.
- `webrun-builder`, whose build engine finds which files to look at and keeps the queue.
- No Workflows: its server part's alarm starts every run.

## Use

```ts
import { ListPairs, PairFolders } from "@statewalker/fragment.folder-sync/api";

await ctx.command(PairFolders)({ a: "resource://notes/docs", b: "resource://bucket/docs" });
const { pairs } = await ctx.command(ListPairs)({});
// [{ state: "synced", files: 12, conflicts: [], … }]
```

The engine, over any three `FilesApi`:

```ts
import { openSync } from "@statewalker/fragment.folder-sync/engine";

const sync = await openSync({ a: disk, b: bucket, state: memory });
await sync.look(); // lists both sides; answers how many files to look at
while ((await sync.step()).left);
await sync.pending(); // [{ path: "plan.md", state: "conflict" }]
await sync.keep("plan.md", "a");
```

## Architecture

- **`engine.ts`** is two source collections (a row per file of each side: its size and time) and
  one task per path, on webrun-builder's engine. Only paths whose rows changed are looked at. A
  record per path keeps what both sides were when they were last the same, which tells a new file from
  one deleted on the other side. A run that is cut goes on where it was.
- **The runtime half** (`pairs.ts`) hears the changes of both folders, waits until they rest, and
  runs the engine a slice at a time.
- **The server part** keeps the pairs, the engines' state (in its own storage) and one alarm. The
  alarm outlives the runtime's sleep and a host's restart. It starts the runs after a change and the
  periodic checks.
- **Changes made elsewhere** are heard at once where the host watches a storage (a disk), else at the
  next check of the whole folders: every 5, 15 (the default) or 60 minutes, or 24 hours, in Settings.

## Test

- `tests/engine.test.ts`: the engine on storages in memory: every case of what is copied, deleted,
  held or left as a conflict, failures, runs cut half way.
- `tests/app.test.ts`: the fragment in the Node host: two storages kept the same as files change,
  a folder of the disk changed from outside, a restart, conflicts, deletions, refused pairs, and who
  may see and change what.
- `tests/view.test.ts`: the view of each member and the dialog. `tests/contract.test.ts`: its
  declarations and its texts in every language.
- The Files application's scenario pairs two storages on every host.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`org.statewalker.assistant`](../org.statewalker.assistant), [`org.statewalker.compare`](../org.statewalker.compare), [`system.explorer`](../system.explorer), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`apps/code-studio`](../../apps/code-studio), [`apps/files`](../../apps/files), [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
