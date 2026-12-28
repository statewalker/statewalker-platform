# @statewalker/fragment.git

Git for a Project's files: status, diff, commit, log, branches, push and pull, with a history view per member, on a real `.git` that the git CLI and GitHub keep working with. It also takes checkpoints of a project in a hidden repository, one before every agent run, so what an agent wrote can be undone.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.git/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `show` | Git | read |  | `unknown-project`, `no-project` |
| `init` | Git: Init | write | agent, mcp | `unknown-project` |
| `status` | Git: Status | read | agent, mcp | `unknown-project`, `not-a-repository`, `refused` |
| `diff` | Git: Diff | read | agent, mcp | `unknown-project`, `not-a-repository`, `refused` |
| `commit` | Git: Commit | write | agent, mcp | `unknown-project`, `not-a-repository`, `refused` |
| `log` | Git: Log | read | agent, mcp | `unknown-project`, `not-a-repository`, `refused` |
| `branches` | Git: Branches | read | agent, mcp | `unknown-project`, `not-a-repository`, `refused` |
| `branch-create` | Git: New Branch | write | agent, mcp | `unknown-project`, `not-a-repository`, `refused` |
| `branch-delete` | Git: Delete Branch | write | agent, mcp | `unknown-project`, `not-a-repository`, `refused` |
| `switch` | Git: Switch Branch | write | agent, mcp | `unknown-project`, `not-a-repository`, `refused` |
| `restore` | Git: Restore | write | agent, mcp | `unknown-project`, `not-a-repository`, `refused` |
| `remotes` | Git: Remotes | read | agent, mcp | `unknown-project`, `not-a-repository`, `refused` |
| `remote-add` | Git: Add Remote | write | agent, mcp | `unknown-project`, `not-a-repository`, `refused` |
| `remote-remove` | Git: Remove Remote | write | agent, mcp | `unknown-project`, `not-a-repository`, `refused` |
| `push` | Git: Push | write | agent, mcp | `unknown-project`, `not-a-repository`, `refused`, `unknown-remote`, `detached`, `push-refused` |
| `pull` | Git: Pull | write | agent, mcp | `unknown-project`, `not-a-repository`, `refused`, `unknown-remote`, `detached`, `not-merged` |
| `checkpoints` | Git: Checkpoints | read |  | `unknown-project` |
| `checkpoint` | Git: Take a Checkpoint | write |  | `unknown-project` |
| `checkpoint-restore` | Git: Restore a Checkpoint | write |  | `unknown-project`, `unknown-checkpoint` |

**View types**

`org.statewalker.git/history`

**Menu items and keys**

- View: Git (`show`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.git/work` | workspace | any |  |
| `org.statewalker.git/server` | workspace | any |  |
| `org.statewalker.assistant/run-hook` | workspace | any |  |
| `system.files/file-status` | workspace | any |  |
| `org.statewalker.compare/version-source` | workspace | any |  |
| `system.files/nature` | workspace | any |  |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `org.statewalker.git/checkpoints` | `true` | Checkpoints (boolean, group `git`) |

**Default path rules**

- `resource://**/.git`: hidden for agents
- `resource://**/.statewalker-checkpoints`: hidden for agents

**Halves**

- Server part (its fragment instance): `run`.
- Client half (`../client/client.tsx`): the components `GitPanel`.

**Requires**

`system.l10n/api` (adapter), `system.files/project` (adapter), `runtime/views` (adapter)
<!-- provides:end -->

- Projects: a command's `project` is a Mount's name (`notes`) or a project's folder inside a Mount, by its URI (`resource://work/apps/site`, a folder with `.project/manifest.json`, or any folder); its `.git` is at that folder, and its files are the folder's. The repository is read and written in git's own layout by webrun-vcs.
- A nature, "Git repository": a project whose folder holds `.git` has it; a manifest naming it where the runtime lacks this fragment has the fragment proposed to the owner.
- The history commands each name their `project` and are exposed to agents and MCP: `status` answers the branch, HEAD and the changed paths with their state; `diff` unified text (`staged`, one `path`); `commit` every change, or `paths` (the caller is the author unless named); `log` (`max`, `path`); `restore` puts `paths` back from the index or a `source` (`staged`); `switch` (`create`) and the branch commands.
- Remotes: `push` (a branch, the current one by default, to the remote's branch of that name; `force`; `token`) and `pull` (fetch and merge: diverged branches are merged, as git's `--no-rebase`; `token`). Smart HTTP over the server part's `fetch` (`https://…`), and HTTPeers (`httpeers://<peer>/<repo>`) through the `GitMesh` adapter (`./api`: `fetch`, `peerUrl`, `token`), which whatever joins the runtime to a mesh provides (`org.statewalker.file-sync`). A remote's URL is checked before any transport, also one written into `.git/config` by other means: only `http(s)://`, `httpeers://`, `httpeers+git://`, never a path, `file://` or ssh (403). A `token` may be `vault:<key>`, the owner's vault's secret, named only by the owner themselves (an editor's or an agent's is refused, 403).
- Access: a command reaches `<project>/.git` as the caller may (read for `status`, `diff`, `log`, `branches`; write for the others), so a hidden `.git` answers 404 and a read-only one 403. What it reports is only what the caller sees. A change to the working tree or the index (`commit`, `switch`, `restore`) is refused (403) while the project holds an entry the caller may not write.
- In the explorer: a source of `system.files`' `FileStatus`. A changed, new or conflicting file has a status that opens this view, and a folder the worst of those inside it with their count, for those who may read the project's `.git` and counting only what they see. One status of a repository serves everybody until its files change, git writes in it, or it is 10 s old (a commit made outside the runtime is on no change stream).
- Two halves: the server part holds webrun-vcs and does git's work, one operation per call. The runtime half, in the app runtime, decides what the caller may do, queues a project's operations, and lends the server part the project's files, and the mesh for a push or a pull, for the time of that call. What git answers comes back whole, and the runtime half leaves out what the caller may not see. During an operation the server part lists each folder git enters once; `status` and `diff` enter no ignored one, such as `node_modules`.
- Default path rules: `resource://**/.git` and `resource://**/.statewalker-checkpoints` hidden for agents only. The owner grants an agent `.git` with a rule for agents (`{ path: "resource://p/.git", mode: "read", agent: true }`).
- Checkpoints (not exposed to agents): `checkpoints` lists a project's, the newest first; `checkpoint` takes one now (`taken` false when nothing changed since the last); `checkpoint-restore` (`id`) puts the files back as it holds them, first taking a checkpoint of the present state (`before`), so restoring that undoes it. A checkpoint is a commit of a hidden repository per project in the fragment's instance (its `sqlite` storage), whose working tree is the project's files: the project's `.git` is never touched. It leaves out `.git/`, `node_modules/` and what the project's `.gitignore` ignores. Access to a project's checkpoints is decided at `<project>/.statewalker-checkpoints` (`CHECKPOINTS`; no file there); restoring also needs every entry of the project writable.
- Before an agent's run (the assistant's `AgentRunHooks`): a checkpoint of every Mount, as the runtime's own work, its message naming the user and not the prompt, unless the setting `org.statewalker.git/checkpoints` is off.
- Side by side: a `VersionSource` of `org.statewalker.compare` (a file as a commit has it, `HEAD` the last one), for those who may read `.git` and the file. With that fragment in the application, a changed file has the button Compare side by side: its last commit and now.
- The history view: `show` (`{ project? }`; View › Git) opens the caller's own view of a project, `historyView(user, project)`, served to that member alone. With no project it is the view that follows the one they work in (the workbench's `projectOf`: that of the file in front, or the one chosen last in a view; a project's folder in a storage kept in one repository shows that repository), unless "Stay on this project" is pressed. It offers every Mount and project folder the member sees. Its data (the changes, the selected file's diff, the history, branches, remotes and checkpoints) is read as the member through the commands, by `show` and by every action (refresh, select, commit, restore, switch, branch, push, pull, init, checkpoint, restore a checkpoint, project); a refusal shows as `error`. When `ProjectChanges` touches its project's files, the view is marked `stale` and the panel reads it again as its member.
- `GitServer` (`./api`): a project's repository served to a peer as git's smart HTTP, as its caller, for whatever carries the requests (`org.statewalker.file-sync`). `serve` answers one request (only git's three, a push only with `push`), and `assertWhole` says whether the caller may read, or write, every entry of the project: a pack carries whole trees, so an exchange needs that. The folder is a working copy: its changes are committed before an answer, and its files follow a push. Every path a pushed commit changes is checked before a ref moves, and a push waits when the folder changed meanwhile.
- `./project`: a project as git names one (`projectOf`), for fragments that take the same names.
- The client half draws the panel (`GitPanel`, with the shadcn kit; a restore is confirmed first); the views' tab (title "Git: <project>", icon `git-branch`) is the view type's. Each command declares its output and its errors (`unknown-project`, `not-a-repository`, `refused` with git's reason, `unknown-remote`, `detached`, `push-refused`, `not-merged`, `unknown-checkpoint`, `no-project`). Its texts, menu and settings are translated by the sidecar `org.statewalker.git.l10n` (de, fr, ru).

## Requires

- `@statewalker/system.files` (`ProjectFiles`: each Mount's FilesApi; `ProjectChanges`, `Nature`), `@statewalker/core.sdk` (`Projects`), `@statewalker/system.l10n` (`L10n`), the runtime's `Views`.
- Optionally `GitMesh`, for HTTPeers remotes; `@statewalker/fragment.assistant/api` (`AgentRunHooks`) for the checkpoints before agent runs, which hold with any fragment that runs them.
- `@statewalker/core.sdk/access` (`AuthError`), `@statewalker/webrun-files-composite`, `@statewalker/webrun-files-rpc`, webrun-vcs (`@statewalker/vcs-commands`, `@statewalker/vcs-store-files`, `@statewalker/vcs-transport`, `@statewalker/vcs-transport-httpeers`).
- For the client half: `@statewalker/core.shell.browser` (`useModel`, `runOn`), `@statewalker/core.ui.view-shadcn`, React.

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

An application includes it by listing `org.statewalker.git` in `Application.fragments`, beside `system.files`. Agents call `org_statewalker_git__status` once the owner grants them `.git`.

## Test

`tests/app.ts` is the fragment's test application: this fragment, `system.l10n`, `system.workbench` and `system.files` in the Node host, driven through the edge as alice (the owner), bob (an editor), carol (a viewer) and alice's agent.

- `tests/history.test.ts`: a repository made by the git CLI round-trips (status, diff and log read it; a commit, branches, switch and restore through the runtime are the CLI's history, `git fsck --strict` holds); a repository the fragment makes in a project the runtime stores; a project that is no repository says so; access (an agent's 404 until granted, a member's hidden paths, a viewer).
- `tests/remotes.test.ts`: push and pull over smart HTTP against the git CLI's own `http-backend` (`tests/http-backend.ts`); a token the server asks for; remotes the CLI sees; remotes on the host's files refused; a vault secret as a token is the owner's alone.
- `tests/mesh.test.ts`: push and pull over HTTPeers through a stand-in `GitMesh` to a peer serving webrun-vcs' `meshGitHandler`; a member's token may not push to main; no mesh, no reach; diverged branches merged; a first pull's files on the change stream.
- `tests/checkpoints.test.ts`: checkpoints taken, listed and restored (files made since removed, ignored files kept, the restore undone), the project's `.git` untouched as the CLI sees it; an agent's run through the assistant preceded by a checkpoint whose restore undoes what the agent wrote, none with the setting off; an agent reaching neither `.git` nor the checkpoints, directly or through its tools.
- `tests/projects.test.ts`: a project folder inside a Mount, by its URI (its own `.git`, commit and log, a checkpoint of the folder only); the git nature; the history view listing the folders and going stale when its project's files change.
- `tests/views.test.ts`: a member's history view, theirs alone, filled as them, its actions run as them (bob's commit refused, alice's seen by the CLI); a project with no repository (a checkpoint, then init).
- `tests/file-status.test.ts`: the statuses the explorer shows, of files, folders, conflicts and a repository inside another project; seen at once after a commit, a restore, a switch and an init; none without `.git`, no count of a hidden entry.
- `tests/halves.test.ts`: the runtime half imports none of webrun-vcs; the files are lent for one operation; a failure keeps its kind between the halves; a folder listed once, and again where it was written, an ignored one by neither `status` nor `diff`; a peer's requests and answers in parts.
- `tests/serving.test.ts`: a repository served to a peer: a push and a pull larger than one part; a path the caller may not write, or a file saved meanwhile, refuses the push.
- `tests/compare.test.ts`: the history view opens the comparison of a file with its last commit; a version of a hidden file, or of a hidden repository, answers 404; no button without the compare fragment.
- `tests/client.test.tsx` (jsdom): `GitPanel` (the tab is the view type's); the changes, the diff and the labels drawn; its buttons run the view's actions.
- `tests/workerd.test.ts`: the test application bundled as a Worker under `workerd serve`, Durable Objects on disk: a repository in a project the runtime stores, its history and branches, checkpoints, a push through workerd's fetch to the git CLI's server, an agent's 404.
- `tests/browser.test.ts`: the repository code in a headless Chromium page over an in-memory FilesApi, with a checkpoints repository beside it; the git CLI reads the page's `.git` (`fsck --strict`). Chromium: `$CHROME`, else Chrome, else Playwright's own.
- `tests/l10n.test.ts`: the sidecar has every key in each language. `tests/contract.test.ts`: the fragment and its api, its default rules, `./project`.

`pnpm test`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`org.statewalker.assistant`](../org.statewalker.assistant), [`org.statewalker.compare`](../org.statewalker.compare), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.file-sync`](../org.statewalker.file-sync), [`apps/code-studio`](../../apps/code-studio), [`apps/file-sync`](../../apps/file-sync).
<!-- layer:end -->
