# @statewalker/fragment.file-sync

The fragment `org.statewalker.file-sync`: a project shared with a peer of an HTTPeers mesh and kept in sync by git, through [`org.statewalker.git`](../org.statewalker.git)'s push and pull over `httpeers://` remotes (its `GitMesh`, which this fragment provides), each share bound to its peer and its grant, and a Sync view per member (statewalker/statewalker-root#861; the projects ADR's decision 15, step 6).

## Provides

- **What is shared:** a project, as org.statewalker.git names one: a mount's name (`notes`) or a project folder inside a mount by its URI (`resource://notes/shared`, a folder with `.project/manifest.json`, or one the runtime configuration declares). The mount is only where its storage attaches (OPFS, a picked folder, a directory on Node, a bucket).
- **Why git:** history, merges of what both sides changed, conflicts left for a person (never last-writer-wins), and the same `.git` the git CLI and GitHub read.
- Commands, `org.statewalker.file-sync/<local>`:
  - `share` (`{ project, peer, mode? }`, the owner's, admin): makes the project a repository if it is none, lets the peer reach the runtime (system.peers' `expose`), and makes a grant: the caller's token narrowed to that peer (`check if peer(…)`) and to the serve commands its mode allows (`read`: `serve-read`; `write`, the default: and `serve-write`). Returns the share and its link, `httpeers://<this peer>/<user>/<runtime>/<share id>#<grant>`, given once. The share keeps only the grant's SHA-256.
  - `unshare` (`{ id }`, admin): the share ends (its grant answers nothing from now on); the peer is taken off system.peers' list when no other share names it.
  - `list` (read; agents and MCP): this host's peer id (`self`), the shares and the joined projects, never a grant.
  - `join` (`{ link, project }`, write): into a new or empty folder: `git init`, the remote `sync`, the join (its grant kept in the fragment's instance, never in `.project/` nor in a view), then a pull. A refused pull undoes the join.
  - `sync` (`{ project }`, write): on a joined project, its changes committed (as the caller), the sharer's pulled (a merge), its own pushed; a push refused because the sharer moved on is pulled and pushed once more. A line both sides changed is a conflict: the result's `conflicts` names the paths, left with git's markers, nothing is pushed, and a sync before the markers are gone does nothing; the next one commits the resolution. On the sharer's side, `sync` commits the project's changes. A refused push (a read share, an ended one) says so; the changes stay committed here.
  - `leave` (`{ project }`, write): stops syncing a joined project; its files and history stay.
  - `serve-read`, `serve-write` (`{ share, method, path, query, headers, body }`): one exchange of git's smart HTTP for a share (`createFetchHandler`, webrun-vcs), the body base64. Only the share's grant reaches them: the caller's token must hash to the share's, so another share's grant, the owner's own token, or the link used from another machine (the grant names its peer, and the runtime's authorizer checks it) answer 404 or 403. A read share answers upload-pack only. The project's `.git` must be the caller's to read (or write) under the path rules. The sharer's folder is a working copy: before answering, its changes are committed (by "File sync"), so the peer pulls what the folder holds now; after a push moved its current branch, its files follow the new commit (git's `updateInstead`) and the change stream hears the paths.
  - `show`: the caller's Sync view. Menu: View › File sync.
- `GitMesh` (org.statewalker.git's adapter, per workspace): each request of a push or a pull to `httpeers://<peer>/<user>/<runtime>/<share>` becomes one serve command on that runtime, over the host's mesh, with the grant the join keeps.
- The Sync view, `syncView(user)` (`file-sync-<user>`, `params.user`: served to that member alone), A2UI: this device's peer id, the shares (Unshare), a Share form (folder, peer, mode) and the link it made, the joined projects (Sync, Leave), a Join form (link, folder), the outcome and a refusal's reason. Its actions run the commands as the member who acted. The client half (`src/client.ts`) gives its tab a title and an icon.
- `./host`: `joinMesh(link)` (a host's entry puts the host on a mesh: its peer id and a fetch reaching another peer's edge), `hostMesh()`, and `peersMeshLink(self, peersFetch)` over system.peers' `peersFetch`. `fileSync({ mesh })` makes the fragment over another mesh (several machines in one process); the default export uses the host's.
- Agents: only `list` is theirs; `.git` stays hidden from them by org.statewalker.git's default rules, and an agent's token shares nothing (403).

## Requires

- `org.statewalker.git` (its commands, run as the caller through `runtime.run`, and `./repo`), `system.files` (`ProjectFiles`, `ReadFile`), `system.peers` (`expose`, `unexpose`), `system.l10n` (`L10n`), the runtime's `Views`.
- `@statewalker/core.access` (`attenuate`, `AuthError`), webrun-vcs (`@statewalker/vcs-commands`, `@statewalker/vcs-store-files`, `@statewalker/vcs-transport`).
- A host on a mesh (`./host`'s `joinMesh`): without one, `share` and `join` are refused and the view says the device is on no mesh.

## Use

An application lists it beside `system.files`, `system.peers` and `org.statewalker.git` ([apps/file-sync](../../apps/file-sync)). Alice runs `share` with Bob's peer id and sends him the link; Bob runs `join` with it and a folder, then `sync` whenever he wants both sides even.

## Test

`tests/app.ts` is the fragment's test application: three machines (alice, bob, carol), each a Node host with a runtime of `testApplication([l10n, workbench, files, peers, git, fileSync({ mesh })])`, on one HTTPeers mesh: each host serves its edge (system.peers' `servePlatform`) and reaches the others with its membership (`peersFetch`) over MessageChannel links. `tests/sync.test.ts`: Bob joins Alice's folder and each sees the other's changes (his reach her folder, hers reach his, both at once merged); a line both changed is a conflict left for a person, then resolved and pushed; a read share pulls and refuses a push; Carol with Bob's link reaches nothing, Bob's grant runs no other command and no other share; an ended share answers nothing; only the owner shares, and only `list` is an agent's tool. `tests/views.test.ts`: Alice shares from her view (the link shown once, no grant in the list), Bob joins and syncs from his; an editor's Share refused with its reason; a member's view is theirs alone. `tests/contract.test.ts`: the id, the commands under it, a link's parts, `./host`. `pnpm test`.
