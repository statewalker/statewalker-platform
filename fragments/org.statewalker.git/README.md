# @statewalker/fragment.git

Git for a Project's files: staging, commits, branches, merges and conflicts, push, pull and clone, on a real `.git` that the git CLI and GitHub keep working with. A Git panel does it all in one column, on a phone too, and the files panels show each repository's branch, its state against its remote and git's letter on every changed file. It also takes checkpoints of a project in a hidden repository, one before every agent run, so what an agent wrote can be undone.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.git/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `show` | Git | read |  | `unknown-project`, `no-project` |
| `init` | Git: Init | write | agent, mcp | `unknown-project`, `refused` |
| `status` | Git: Status | read | agent, mcp | `unknown-project`, `not-a-repository`, `refused` |
| `diff` | Git: Diff | read | agent, mcp | `unknown-project`, `not-a-repository`, `refused` |
| `commit` | Git: Commit | write | agent, mcp | `unknown-project`, `not-a-repository`, `refused` |
| `stage` | Git: Stage Changes | write | agent, mcp | `unknown-project`, `not-a-repository`, `refused`, `nobody-to-ask` |
| `unstage` | Git: Unstage Changes | write | agent, mcp | `unknown-project`, `not-a-repository`, `refused` |
| `discard` | Git: Discard Changes | write | agent, mcp | `unknown-project`, `not-a-repository`, `refused`, `nobody-to-ask` |
| `resolve` | Git: Resolve Conflicts | write | agent, mcp | `unknown-project`, `not-a-repository`, `refused`, `nobody-to-ask` |
| `merge` | Git: Merge Branch | write | agent, mcp | `unknown-project`, `not-a-repository`, `refused` |
| `merge-abort` | Git: Abort Merge | write | agent, mcp | `unknown-project`, `not-a-repository`, `refused`, `nobody-to-ask` |
| `open-changes` | Git: Open Changes | read |  | `unknown-project`, `not-a-repository`, `refused` |
| `commit-files` | Git: Files of a Commit | read | agent, mcp | `unknown-project`, `not-a-repository`, `refused` |
| `ignore` | Git: Add to .gitignore | write | agent, mcp | `unknown-project` |
| `log` | Git: Log | read | agent, mcp | `unknown-project`, `not-a-repository`, `refused` |
| `branches` | Git: Branches | read | agent, mcp | `unknown-project`, `not-a-repository`, `refused` |
| `branch-create` | Git: New Branch | write | agent, mcp | `unknown-project`, `not-a-repository`, `refused` |
| `branch-delete` | Git: Delete Branch | write | agent, mcp | `unknown-project`, `not-a-repository`, `refused`, `nobody-to-ask`, `unmerged` |
| `switch` | Git: Switch Branch | write | agent, mcp | `unknown-project`, `not-a-repository`, `refused` |
| `restore` | Git: Restore | write | agent, mcp | `unknown-project`, `not-a-repository`, `refused` |
| `remotes` | Git: Remotes | read | agent, mcp | `unknown-project`, `not-a-repository`, `refused` |
| `remote-add` | Git: Add Remote | write | agent, mcp | `unknown-project`, `not-a-repository`, `refused` |
| `remote-remove` | Git: Remove Remote | write | agent, mcp | `unknown-project`, `not-a-repository`, `refused` |
| `push` | Git: Push | write | agent, mcp | `unknown-project`, `not-a-repository`, `refused`, `unknown-remote`, `needs-token`, `detached`, `push-refused` |
| `pull` | Git: Pull | write | agent, mcp | `unknown-project`, `not-a-repository`, `refused`, `unknown-remote`, `needs-token`, `detached`, `not-merged` |
| `fetch` | Git: Fetch | write | agent, mcp | `unknown-project`, `not-a-repository`, `refused`, `unknown-remote`, `needs-token` |
| `sync` | Git: Synchronize | write | agent, mcp | `unknown-project`, `not-a-repository`, `refused`, `unknown-remote`, `needs-token`, `detached`, `push-refused`, `not-merged` |
| `clone` | Git: Clone Repository | write | agent, mcp | `unknown-project`, `refused`, `needs-token`, `not-empty` |
| `bundle-export` | Git: Export as Bundle | write | agent, mcp | `unknown-project`, `not-a-repository`, `refused`, `nothing-to-export`, `file-exists` |
| `bundle-import` | Git: Import from Bundle | write | agent, mcp | `unknown-project`, `refused`, `no-bundle`, `not-a-bundle`, `missing-base`, `holds-files` |
| `checkpoints` | Git: Checkpoints | read |  | `unknown-project` |
| `checkpoint` | Git: Take a Checkpoint | write |  | `unknown-project` |
| `checkpoint-restore` | Git: Restore a Checkpoint | write |  | `unknown-project`, `unknown-checkpoint` |
| `open-version` | Git: Open a Version as a Folder | write | agent, mcp | `unknown-project`, `not-a-repository`, `refused`, `unknown-version` |
| `close-version` | Git: Close a Version | write | agent, mcp | `not-a-version` |

**View types**

`org.statewalker.git/history`

**Menu items and keys**

- View: Git (`show`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.git/work` | workspace | any |  |
| `org.statewalker.git/server` | workspace | any |  |
| `system.workbench/call-preview` | workspace | any |  |
| `org.statewalker.assistant/run-hook` | workspace | any |  |
| `system.files/file-status` | workspace | any |  |
| `system.files/file-marks` | workspace | any |  |
| `system.files/file-actions` | workspace | any |  |
| `system.files/moves` | workspace | any |  |
| `system.files/storage-type` | workspace | any |  |
| `system.files/file-marks` | workspace | any |  |
| `system.files/file-actions` | workspace | any |  |
| `org.statewalker.compare/version-source` | workspace | any |  |
| `system.files/file-baseline` | workspace | any |  |
| `system.files/nature` | workspace | any |  |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `org.statewalker.git/checkpoints` | `true` | Checkpoints (boolean, group `git`) |
| `org.statewalker.git/files-changes` | `true` | Changes in the files panels (boolean, group `git`) |
| `org.statewalker.git/files-colors` | `true` | Colors of the files' names (boolean, group `git`) |
| `org.statewalker.git/files-branch` | `true` | Branch in the files panels (boolean, group `git`) |

**Default path rules**

- `resource://**/.git`: hidden for agents
- `resource://**/.statewalker-checkpoints`: hidden for agents

**Halves**

- Server part (its fragment instance): `run`, `used`, `histories`, `historiesMoved`, `usedAt`.
- Client half (`../client/client.tsx`): the components `GitPanel`.

**Requires**

`system.l10n/api` (adapter), `system.files/project` (adapter), `runtime/views` (adapter)
<!-- provides:end -->

- Projects: a command's `project` is a Mount's name (`notes`) or a project's folder inside a Mount, by its URI (`resource://work/apps/site`, a folder with `.project/manifest.json`, or any folder); its `.git` is at that folder, and its files are the folder's. The repository is read and written in git's own layout by webrun-vcs.
- A folder of the person's computer (a Mount with the backend `page-local` or `local`): the browser lets no page write in a `.git` there, so the workspace keeps the history of a repository made, cloned or imported in it, in the fragment's instance (its `sqlite` storage), and git works on the two as on one folder; `init` tells the person. Git on the computer does not see that history: `bundle-export` takes it out as a file that `git clone` reads. It goes by the folder picked, not by the Mount, so mounting the same folder again in the same browser finds it; it follows a folder renamed or moved here, not one renamed on the computer, and it stays when the folder is deleted. A `.git` that a program on the computer made is read there, and a command that writes in it ends with `storage-refused`.
- A nature, "Git repository": a project whose folder holds `.git` has it; a manifest naming it where the runtime lacks this fragment has the fragment proposed to the owner.
- The history commands each name their `project` and are exposed to agents and MCP: `status` answers the branch, HEAD and the changed paths with their state; `diff` unified text (`staged`, one `path`); `commit` every change, or `paths` (the caller is the author unless named); `log` (`max`, `path`); `restore` puts `paths` back from the index or a `source` (`staged`); `switch` (`create`; a branch only a remote has is made here, following it) and the branch commands.
- The index: `stage`, `unstage`, and `commit` with `staged` (what is staged alone) or `amend`. A `status` entry has git's two letters, `staged` and `unstaged`. `discard` puts files back as staged or committed, and deletes new ones as `git clean -fd` does: ignored files and repositories of their own stay. `ignore` adds paths to the project's `.gitignore`.
- Merges: `merge` a branch; a merge or a pull that conflicts leaves the conflicts in the files, as git does, and `status` names the branch under `merging`. `resolve` takes one side (`ours`, `theirs`) of files, `stage` marks an edited one as resolved, `commit` ends the merge and `merge-abort` gives it up.
- What loses work asks first where a person runs it: `discard`, `resolve`, `merge-abort` and `branch-delete` with `ask` show a dialog on the caller's page.
- Remotes: `push` (a branch, the current one by default, the current one to the branch it follows there, else, and any named one, to the one of its name; the current one follows it from then on when it followed none, or one that is gone; `force`; `token`) and `pull` (fetch and merge: diverged branches are merged, as git's `--no-rebase`; `token`); `fetch`; `sync`, which pulls, then pushes, and publishes a branch the remote does not have; `clone` into an empty folder (one that fails takes back only what it brought). `status` tells the branch followed and how many commits each side has more (`upstream`). A remote that asks who one is: a person on a page is asked for a token in a dialog, kept in memory for them and the address contacted (a push's own, where the configuration gives one) until the runtime restarts, and sent to no other; others get `needs-token`. Smart HTTP over the server part's `fetch` (`https://…`), and HTTPeers (`httpeers://<peer>/<repo>`) through the `GitMesh` adapter (`./api`: `fetch`, `peerUrl`, `token`), which whatever joins the runtime to a mesh provides (`org.statewalker.file-sync`). A remote's URL is checked before any transport, also one written into `.git/config` by other means: only `http(s)://`, `httpeers://`, `httpeers+git://`, never a path, `file://` or ssh (403). A `token` may be `vault:<key>`, the owner's vault's secret, named only by the owner themselves (an editor's or an agent's is refused, 403).
- Access: a command reaches `<project>/.git` as the caller may (read for `status`, `diff`, `log`, `branches`; write for the others), so a hidden `.git` answers 404 and a read-only one 403. What it reports is only what the caller sees. A change to the working tree or the index (`commit`, `switch`, `restore`) is refused (403) while the project holds an entry the caller may not write.
- In the files panels, through `system.files`: `FileStatus`, git's letter and colour on a changed, new or conflicting file (`M`, `A`, `D`, `R`, `U` untracked, `C` conflict), on a folder the number of changes inside it in the colour of the worst, and grey for what is ignored; `FileMarks`, on a repository's folder its branch and how it stands to its remote (`main ✓`, `main ↑2 ↓1`), with a box of details; `FileActions`, a Git submenu of what applies to the files selected, or to make a repository of a folder in none. For those who may read the project's `.git` and counting only what they see. One status of a repository serves everybody until its files change, git writes in it, or it is 10 s old (a commit made outside the runtime is on no change stream). The settings `files-changes`, `files-colors` and `files-branch` (on; Settings › Git) take the letters and counts, the colours, or the branch out of the lists; File Info and File Properties still tell them.
- Two halves: the server part holds webrun-vcs and does git's work, one operation per call. The runtime half, in the app runtime, decides what the caller may do, queues a project's operations, and lends the server part the project's files, and the mesh for a push or a pull, for the time of that call. What git answers comes back whole, and the runtime half leaves out what the caller may not see. During an operation the server part lists each folder git enters once; `status` and `diff` enter no ignored one, such as `node_modules`.
- Default path rules: `resource://**/.git` and `resource://**/.statewalker-checkpoints` hidden for agents only, so an agent's file tools see neither.
- Agents all the same are told the history (`status`, `diff`, `log`, `commit-files`, `branches`), without the files hidden from them, and `commit`; one held to chosen files (a chat on a collection) is not. A commit asks its person each time (`ASK_FIRST`), showing the message and every file it records (each file of a new folder too), unless they chose another policy for that command. An agent's commit that would record another file is refused. One that comes past the policy (the JSON API with an agent's token), or replaces the last commit, is a 404, and so is every other command: undoing, branches, remotes, pushing. The owner opens those with a rule for agents (`{ path: "resource://p/.git", mode: "write", agent: true }`), and closes all of it with the mode `hidden`.
- Checkpoints (not exposed to agents): `checkpoints` lists a project's, the newest first; `checkpoint` takes one now (`taken` false when nothing changed since the last); `checkpoint-restore` (`id`) puts the files back as it holds them, first taking a checkpoint of the present state (`before`), so restoring that undoes it. A checkpoint is a commit of a hidden repository per project in the fragment's instance (its `sqlite` storage), whose working tree is the project's files: the project's `.git` is never touched. It leaves out `.git/`, `node_modules/` and what the project's `.gitignore` ignores. Access to a project's checkpoints is decided at `<project>/.statewalker-checkpoints` (`CHECKPOINTS`; no file there); restoring also needs every entry of the project writable.
- Before an agent's run (the assistant's `AgentRunHooks`): a checkpoint of every Mount, as the runtime's own work, its message naming the user and not the prompt, unless the setting `org.statewalker.git/checkpoints` is off. Another one follows the run when it changed something, and the run tells its member which files differ between the two, of those they may write. Undoing it (the assistant's `UndoRun`) takes a checkpoint of the present state and puts back these files alone; one that is no longer as the run left it is named first. What somebody else wrote while the run went on, its member on their own page too, is not the run's; a file that both wrote is named first, and so is what two runs of one member, at work at once, wrote: nobody can tell them apart. What is done to a folder (it is moved, or removed) counts for all that is in it. What stands now in the place of a file (a folder of its name, or a file named as its folder) is named too; when a part of it is not the member's to write, or in no checkpoint because `.gitignore` leaves it out, the file is not put back. A change that no member is known for (a program outside) counts as the run's. Files that `.gitignore` ignored before the run are not told nor put back. With over 1000 files written by others meanwhile, the run tells none of that project's.
- In the code editors: a `FileBaseline`, the last commit's text, against which they mark the added, changed and removed lines.
- A version as a folder: `open-version` (`project`, and a commit, a branch or a tag as `version`) mounts the files of that commit, read-only, beside the project's folder: `doc` gets `doc-ab34eh1` next to it. The files are read from the repository's objects when somebody opens them; nothing is copied, and `.git` and the working tree stay as they are. A branch opens as the commit it is at then. A member sees in a version no more than in the project's folder, and only if they may read its `.git`; everybody who may sees the same folder. `close-version` takes it away; so do unmounting its storage, and moving or deleting the project's folder. One nobody read for a day goes when the runtime wakes or another version is opened. It belongs to the runtime: it is no project, search does not index it, and an export leaves it out. The explorer's box of details tells the commit, and a file's menu in a version compares it with the present one. A symbolic link shows as a file that holds its target, a submodule as an empty folder.
- Side by side: a `VersionSource` of `org.statewalker.compare` (a file as a commit has it, `HEAD` the last one), for those who may read `.git` and the file. With that fragment in the application, choosing a changed file opens its comparison, its last commit and now, and choosing a commit's file what the commit did to it (`open-changes`).
- The Git view: `show` (`{ project?, path?, panel? }`; View › Git) opens the caller's own view of a project, `historyView(user, project)`, served to that member alone. With no project it is the view that follows the one they work in (the workbench's `projectOf`: that of the file in front, or the one chosen last in a view; a project's folder in a storage kept in one repository shows that repository, and a storage or project that is no repository the only one inside it), unless "Stay on this project" is pressed. With `panel`, a named project is shown in that one view: what the files panels do. It offers every Mount, project folder and repository the member sees. Its data (the changes, the history, whole or of one `path`, a commit's files, branches, remotes and checkpoints) is read as the member through the commands, by `show` and by every action; a refusal shows as `error`. When its project's files change or git writes in its repository, the view is marked `stale` and the panel reads it again as its member.
- `GitServer` (`./api`): a project's repository served to a peer as git's smart HTTP, as its caller, for whatever carries the requests (`org.statewalker.file-sync`). `serve` answers one request (only git's three, a push only with `push`), and `assertWhole` says whether the caller may read, or write, every entry of the project: a pack carries whole trees, so an exchange needs that. The folder is a working copy: its changes are committed before an answer, and its files follow a push. Every path a pushed commit changes is checked before a ref moves, and a push waits when the folder changed meanwhile.
- `./project`: a project as git names one (`projectOf`), for fragments that take the same names.
- The client half draws the panel (`GitPanel`, with the shadcn kit): the branch and the remote on top, the repository's state in a line (what is not committed, what is to push and to pull), the message and its button (Ctrl+Enter), then conflicts, staged changes and changes, each file with its actions, the last commits (Show more lists older ones, up to 1000) with the branches at them, marked when they are not pushed (↑) or not pulled (↓) yet, an opened commit with its files and a button that opens it as a folder, and the remotes and checkpoints; while it is in front, its commands are in the page's toolbox and in a Git menu of the menu bar (`client/tools.ts`): commit, stage, synchronize, pull, push, branches, a remote, a clone into a folder one names, or making the repository where there is none; the views' tab (title "Git: <project>", icon `git-branch`) is the view type's. Each command declares its output and its errors (`unknown-project`, `not-a-repository`, `refused` with git's reason, `unknown-remote`, `detached`, `push-refused`, `not-merged`, `needs-token`, `unmerged`, `not-empty`, `unknown-checkpoint`, `no-project`). Its texts, menu and settings are translated by the sidecar `org.statewalker.git.l10n` (de, fr, ru).

## Requires

- `@statewalker/system.files` (`ProjectFiles`: each Mount's FilesApi; `ProjectChanges`, `Nature`), `@statewalker/core.sdk` (`Projects`), `@statewalker/system.l10n` (`L10n`), the runtime's `Views`.
- Optionally `GitMesh`, for HTTPeers remotes; `@statewalker/fragment.assistant/api` (`AgentRunHooks`) for the checkpoints before agent runs, which hold with any fragment that runs them.
- `@statewalker/core.sdk/access` (`AuthError`), `@statewalker/webrun-files-composite`, `@statewalker/webrun-files-rpc`, webrun-vcs (`@statewalker/vcs-commands`, `@statewalker/vcs-store-files`, `@statewalker/vcs-transport`, `@statewalker/vcs-transport-httpeers`).
- For the client half: `@statewalker/core.shell.browser` (`useModel`, `runOn`, `usePanelTools`), `@statewalker/core.ui.view-shadcn`, React.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import git from "@statewalker/fragment.git";
import { server as gitServer } from "@statewalker/fragment.git/server";
import { Commit, GetStatus, Init, Log } from "@statewalker/fragment.git/api";
import files from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import { WriteFile } from "@statewalker/system.files/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

const app = await testApplication([
  l10n,
  workbench,
  withServer(files, filesServer),
  withServer(git, gitServer),
]);
await app.run(Init, { project: "notes" }); // { created: true }
await app.run(WriteFile, { uri: "resource://notes/a.md", text: "# A\n" });
await app.run(GetStatus, { project: "notes" }); // { branch: "main", clean: false, entries: [{ path: "a.md", state: "untracked" }] }
await app.run(Commit, { project: "notes", message: "First" }); // { id: "1088c4c…" }
await app.run(Log, { project: "notes" }); // { commits: [{ message: "First\n", author: "test", … }] }
```

A project's history also goes to one file, a git bundle, and back; the git CLI reads and writes the same files:

```ts
import { ExportBundle, ImportBundle } from "@statewalker/fragment.git/api";

const file = "resource://notes/notes.bundle";
await app.run(ExportBundle, { project: "notes", file }); // { file, size: 412 }
await app.run(ExportBundle, { project: "notes", file: "resource://notes/new.bundle", since: "v1" }); // only what is new since the tag v1
await app.run(ImportBundle, { project: "resource://notes/copy", file }); // { imported: { created: ["main"], updated: [], diverged: [], kept: [] } }
```

An import never loses a commit of the project's own: a branch only moves forward, and one with other commits on both sides stays, the bundle's beside it as `bundle/<branch>`, to be merged. A bundle is written and read a part at a time, never held whole: on workerd, one of 143 MB added about 50 MB to the process at the peak of its export and 90 MB at that of its import. Whether a deployed Durable Object keeps within its 128 MB with a repository of that size is not tested.

An application includes it by listing `org.statewalker.git` in `Application.fragments`, beside `system.files`. Agents call `org_statewalker_git__status`, and `org_statewalker_git__commit`, which asks their person.

## Test

`tests/app.ts` is the fragment's test application: this fragment, `system.l10n`, `system.workbench` and `system.files` in the Node host, driven through the edge as alice (the owner), bob (an editor), carol (a viewer) and alice's agent.

- `tests/history.test.ts`: a repository made by the git CLI round-trips (status, diff and log read it; a commit, branches, switch and restore through the runtime are the CLI's history, `git fsck --strict` holds); a repository the fragment makes in a project the runtime stores; a project that is no repository says so; access (what an agent is told, and its 404 for the rest until granted, a member's hidden paths, a viewer).
- `tests/changes.test.ts`: staging, discarding, amending, ignoring, merging, resolving and aborting, and a commit's files, each checked by the git CLI.
- `tests/remotes.test.ts`: push and pull over smart HTTP against the git CLI's own `http-backend` (`tests/http-backend.ts`); a token the server asks for; the counts against the remote, a synchronization, a published branch, a clone; a pull that conflicts; remotes the CLI sees; remotes on the host's files refused; a vault secret as a token is the owner's alone.
- `tests/bundles.test.ts`: bundles exchanged with the git CLI both ways, whole and since a tag; branches moved forward, kept or set beside the project's own; a bundle that is cut short, lies or lacks its base leaves nothing; who may export; the dialogs.
- `tests/lent-files.test.ts`: the way from the server part to the project's files, by the calls it takes: small files in one, a pack's windows from few blocks, folders asked for once.
- `tests/mesh.test.ts`: push and pull over HTTPeers through a stand-in `GitMesh` to a peer serving webrun-vcs' `meshGitHandler`; a member's token may not push to main; no mesh, no reach; diverged branches merged; a first pull's files on the change stream.
- `tests/checkpoints.test.ts`: checkpoints taken, listed and restored (files made since removed, ignored files kept, the restore undone), the project's `.git` untouched as the CLI sees it; an agent's run through the assistant preceded by a checkpoint whose restore undoes what the agent wrote, none with the setting off; an agent's commit only once its person allows it; an agent reaching neither `.git`'s files nor the checkpoints, directly or through its tools.
- `tests/picked-folder.test.ts`: a folder of the person's computer, whose `.git` the browser protects: its history kept in the workspace, through a commit, a rename, and a bundle out and in; a repository the git CLI made there, read and not written.
- `tests/projects.test.ts`: a project folder inside a Mount, by its URI (its own `.git`, commit and log, a checkpoint of the folder only); the git nature; the history view listing the folders and going stale when its project's files change.
- `tests/views.test.ts`: a member's history view, theirs alone, filled as them, its actions run as them (bob's commit refused, alice's seen by the CLI); a project with no repository (a checkpoint, then init); staging and committing, a commit's files, a file's history; what is lost asked for first; a repository in a folder that is no project.
- `tests/version-folders.test.ts`: a commit, a branch and a tag opened as folders with the files they hold; nobody writes there; a member's hidden paths hidden there too; gone with the repository's mount, or unused for a day; not searched and not exported.
- `tests/file-status.test.ts`: the statuses the explorer shows, of files, folders, conflicts and a repository inside another project, their letters and colours, the branch on a repository's folder and the Git menu; seen at once after a commit, a restore, a switch and an init; none without `.git`, no count of a hidden entry.
- `tests/halves.test.ts`: the runtime half imports none of webrun-vcs; the files are lent for one operation; a failure keeps its kind between the halves; a folder listed once, and again where it was written, an ignored one by neither `status` nor `diff`; a peer's requests and answers in parts.
- `tests/serving.test.ts`: a repository served to a peer: a push and a pull larger than one part; a path the caller may not write, or a file saved meanwhile, refuses the push.
- `tests/compare.test.ts`: the history view opens the comparison of a file with its last commit; a version of a hidden file, or of a hidden repository, answers 404; no comparison without the compare fragment; the text the editors compare with.
- `tests/client.test.tsx` (jsdom): `GitPanel` (the tab is the view type's); the changes, conflicts, remote counts and labels drawn; its buttons and its tools run the view's actions.
- `tests/workerd.test.ts`: the test application bundled as a Worker under `workerd serve`, Durable Objects on disk: a repository in a project the runtime stores, its history and branches, checkpoints, a push through workerd's fetch to the git CLI's server, a bundle exported and imported, an agent's access.
- `tests/browser.test.ts`: the repository code in a headless Chromium page over an in-memory FilesApi, with a checkpoints repository beside it; the git CLI reads the page's `.git` (`fsck --strict`). Chromium: `$CHROME`, else Chrome, else Playwright's own.
- `tests/l10n.test.ts`: the sidecar has every key in each language. `tests/contract.test.ts`: the fragment and its api, its default rules, `./project`.

`pnpm test`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`org.statewalker.assistant`](../org.statewalker.assistant), [`org.statewalker.compare`](../org.statewalker.compare), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.build-fragment`](../org.statewalker.build-fragment), [`org.statewalker.deploy`](../org.statewalker.deploy), [`org.statewalker.file-sync`](../org.statewalker.file-sync), [`org.statewalker.scripts`](../org.statewalker.scripts), [`org.statewalker.sites`](../org.statewalker.sites), [`apps/code-studio`](../../apps/code-studio), [`apps/file-sync`](../../apps/file-sync), [`apps/files`](../../apps/files), [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
