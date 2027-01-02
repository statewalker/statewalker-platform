# @statewalker/fragment.file-sync

Shares a Project with another machine of an HTTPeers mesh and keeps both copies in sync with git: the owner shares a folder and sends the link it gives, the other side joins it into a folder of their own, and each sync merges both sides' changes, leaving a line both changed as a conflict for a person. It works through `org.statewalker.git`'s push and pull, and gives each member a Sync view.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.file-sync/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `share` | File sync: Share | admin |  | `no-mesh`, `unknown-project` |
| `unshare` | File sync: Unshare | admin |  | `not-found` |
| `list` | File sync: List | read | agent, mcp |  |
| `join` | File sync: Join | write |  | `no-mesh`, `unknown-project`, `joined-already`, `not-empty`, `pull-failed` |
| `leave` | File sync: Leave | write |  | `not-joined` |
| `sync` | File sync: Sync | write |  | `not-synced`, `pull-failed`, `push-refused` |
| `serve-read` | File sync: Serve a pull | read |  |  |
| `serve-write` | File sync: Serve a push | write |  |  |
| `show` | Sync with Another Server | read |  |  |

**View types**

`org.statewalker.file-sync/sync`

**Menu items and keys**

- View: Sync with Another Server (`show`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.file-sync/store` | workspace | any |  |
| `org.statewalker.git/mesh` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |

**Halves**

- Server part (its fragment instance): `shares`, `putShare`, `removeShare`, `joins`, `putJoin`, `removeJoin`.

**Requires**

`system.l10n/api` (adapter), `system.files/project` (adapter), `runtime/views` (adapter), `org.statewalker.git/server` (adapter)
<!-- provides:end -->

- **What is shared:** a Project, as `org.statewalker.git` names one: a Mount's name (`notes`) or a project folder inside a Mount by its URI (`resource://notes/shared`).
- **Why git:** history, merges of what both sides changed, conflicts left for a person (never last-writer-wins), and the same `.git` the git CLI and GitHub read.
- `ShareProject` (`{ project, peer, mode? }`, the owner's alone: it needs admin) makes the project a repository if it is none, lets the peer reach the runtime (`system.peers`' `expose`), and makes a grant: the caller's token narrowed to that peer (`check if peer(…)`) and to the serve commands its mode allows (`read`: `serve-read`; `write`, the default: and `serve-write`). It answers the share and its link, `httpeers://<this peer>/<user>/<runtime>/<share id>#<grant>`, given once; the share keeps only the SHA-256 of the grant as the edge hands it over (narrowed to the runtime).
- `Unshare` (`{ id }`, admin) ends a share: its grant answers nothing from now on, and the peer is taken off `system.peers`' list when no other share names it.
- `ListSync` answers this host's peer id (`self`), the shares and the joined projects, never a grant. It is the only command exposed to agents; an agent's token shares nothing (403), and `.git` stays hidden from agents by `org.statewalker.git`'s default rules.
- `Join` (`{ link, project }`) joins a share into a new or empty folder: `git init`, the remote `sync` (`REMOTE`), the join (its grant kept in the fragment's instance, never in `.project/` nor in a view), then a pull. A refused pull undoes the join.
- `Sync` (`{ project }`) on a joined project commits its changes (as the caller), pulls the sharer's (a merge) and pushes its own; a push refused because the sharer moved on is pulled and pushed once more. A line both sides changed is a conflict: the result's `conflicts` names the paths, left with git's markers, nothing is pushed, and a sync before the markers are gone does nothing; the next one commits the resolution. On the sharer's side, `Sync` commits the project's changes. A refused push (a read share, an ended one) says so; the changes stay committed here. `Leave` stops syncing a joined project; its files and history stay.
- `ServeRead` and `ServeWrite` (`{ share, method, path, query, headers, body }`) answer one exchange of git's smart HTTP for a share, the body base64, through `org.statewalker.git`'s `GitServer`, which holds git's library and routes only the three requests it checks. Only the share's grant reaches them: another share's grant, the owner's own token, or the link used from another machine (the grant names its peer) answer 404 or 403. A read share answers upload-pack only.
- **Access:** the project's `.git` must be the caller's to read (or write) under the path rules. A pack carries whole trees and their history, so per-path rules cannot hold inside one: a pull is answered only while the peer may read the whole project (`.git` aside), a push only while it may write the whole project, and every path a pushed commit changes is checked again before any ref moves (a path the peer may not write rejects the ref's update; the refs stay as they were). `ShareProject` checks the same as the owner, and every exchange checks again as the grant, since rules change. **The peer sees the shared project's full history, deleted files included**: hiding a path later does not take back what was already pulled.
- The sharer's folder is a working copy: before answering, its changes are committed (by "File sync"), so the peer pulls what the folder holds now; after a push moved its current branch, its files follow the new commit (git's `updateInstead`) and the change stream hears the paths.
- `GitMesh` (`org.statewalker.git`'s adapter, per workspace): each request of a push or a pull to `httpeers://<peer>/<user>/<runtime>/<share>` becomes one serve command on that runtime, over the host's mesh, with the grant the join keeps.
- The Sync view, `syncView(user)` (served to that member alone): this device's peer id, the shares (Unshare), a Share form (folder, peer, mode) and the link it made, the joined projects (Sync, Leave), a Join form (link, folder), the outcome and a refusal's reason. Its actions run the commands as the member who acted. Its view type gives its tab a title and an icon (no client half), and it reloads when the shares or the joins change (`SyncChanged`, announced by the server part), whoever changed them.
- **Errors:** what a caller can act on is a declared error (`code`, `data`, a message translated as `error.<code>`): `no-mesh`, `unknown-project`, `not-found` (Unshare), `joined-already`, `not-empty`, `not-joined`, `not-synced`, `pull-failed` and `push-refused` (its `reason` git's). A refusal of access (an agent, an editor's share, a serve command without its grant) stays a 401, 403 or 404.
- `./host` (`@statewalker/system.peers/mesh`' host mesh, one per realm): `joinMesh(link)` (a host's entry puts the host on a mesh: its peer id and a fetch reaching another peer's edge), `hostMesh()`, and `peersMeshLink(self, peersFetch)` over `system.peers`' `peersFetch`. `fileSync({ mesh })` makes the fragment over another mesh (several machines in one process); the default export uses the host's.
- Without a mesh, the view says what it needs and who can give it, and leads to its help page.

## Requires

- `@statewalker/fragment.git` (its commands, run as the caller through `runtime.run`, `GitServer`, which serves the shares, and `./project`), `@statewalker/system.files` (`ProjectFiles`, `ReadFile`), `@statewalker/system.peers` (`expose`, `unexpose`), `@statewalker/system.l10n` (`L10n`), the runtime's `Views`.
- `@statewalker/core.sdk/access` (`AuthError`), `@statewalker/core.sdk/access/tokens` (`attenuate`).
- A host on a mesh (`./host`'s `joinMesh`): without one, `ShareProject` and `Join` are refused and the view says the device is on no mesh.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import git from "@statewalker/fragment.git";
import { server as gitServer } from "@statewalker/fragment.git/server";
import { fileSync } from "@statewalker/fragment.file-sync";
import { server as fileSyncServer } from "@statewalker/fragment.file-sync/server";
import { ListSync, ShareProject } from "@statewalker/fragment.file-sync/api";
import files from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import { WriteFile } from "@statewalker/system.files/api";
import l10n from "@statewalker/system.l10n";
import peers from "@statewalker/system.peers";
import { server as peersServer } from "@statewalker/system.peers/server";
import workbench from "@statewalker/system.workbench";

// this host on a mesh as `peer-alice` (a host's entry calls `joinMesh` from ./host instead)
const mesh = () => ({ self: "peer-alice", fetch: async () => new Response("No such peer", { status: 404 }) });
const app = await testApplication([
  l10n,
  workbench,
  withServer(files, filesServer),
  withServer(peers, peersServer),
  withServer(git, gitServer),
  withServer(fileSync({ mesh }), fileSyncServer),
], { owner: "alice" });
await app.run(WriteFile, { uri: "resource://notes/shared/a.md", text: "# A\n" });
await app.run(ShareProject, { project: "resource://notes/shared", peer: "peer-bob" });
// { share: { id, peer: "peer-bob", mode: "write", … }, link: "httpeers://peer-alice/alice/test/<id>#<grant>" }
await app.run(ListSync); // { self: "peer-alice", shares: [{ project: "resource://notes/shared", … }], joined: [] }
```

Bob then runs `Join` with the link and a folder of his own, and `Sync` whenever he wants both sides even. An application includes the fragment by listing `org.statewalker.file-sync` in `Application.fragments`, beside `system.files`, `system.peers` and `org.statewalker.git` (as `apps/file-sync` does).

## Test

`tests/app.ts` is the fragment's test application: three machines (alice, bob, carol), each a Node host with a runtime of `testApplication([l10n, workbench, files, peers, git, fileSync({ mesh })])`, on one HTTPeers mesh: each host serves its edge (`system.peers`' `servePlatform`) and reaches the others with its membership (`peersFetch`) over MessageChannel links.

- `tests/sync.test.ts`: Bob joins Alice's folder and each sees the other's changes (his reach her folder, hers reach his, both at once merged); a line both changed is a conflict left for a person; a read share pulls and refuses a push; Carol with Bob's link reaches nothing, and Bob's grant runs no other command and no other share; an ended share answers nothing; only the owner shares, and only `list` is an agent's tool; a folder that hides a path from the peer cannot be shared, nor pulled once a rule hides one; a push needs the whole folder writable, and a pushed path the peer may not write is rejected with the sharer's refs unchanged; a crafted path or query to a serve command reaches nothing.
- `tests/views.test.ts`: Alice shares from her view (the link shown once, no grant in the list), Bob joins and syncs from his; an editor's Share refused with its reason; a member's view is theirs alone.
- `tests/contract.test.ts`: the id, the commands under it, a link's parts, `./host` joining and leaving a mesh.

All on Node: `pnpm test`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`org.statewalker.git`](../org.statewalker.git), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.peers`](../system.peers), [`system.workbench`](../system.workbench).
- Used by: [`apps/code-studio`](../../apps/code-studio), [`apps/file-sync`](../../apps/file-sync), [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
