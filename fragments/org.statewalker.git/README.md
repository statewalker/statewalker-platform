# @statewalker/fragment.git

The fragment `org.statewalker.git`: a project's history in its own `.git` on webrun-vcs, read and written as git's own layout so the git CLI and GitHub keep working with it (statewalker/statewalker-root#858, the projects ADR's decision 13).

## Provides

- Commands, `org.statewalker.git/<local>`, each naming its `project`, exposed to agents and MCP: `init`, `status` (the branch, HEAD, the changed paths and their state), `diff` (unified text; `staged`, one `path`), `commit` (every change, or `paths`; the caller is the author unless named), `log` (`max`, `path`), `branches`, `branch-create`, `branch-delete`, `switch` (`create`), `restore` (`paths`, from the index or a `source`; `staged`).
- Remotes, `org.statewalker.git/<local>`, also for agents and MCP: `remotes`, `remote-add`, `remote-remove`, `push` (a branch, the current one by default, to the remote's branch of that name; `force`; `token`), `pull` (fetch and merge; `token`). Smart HTTP over the runtime's `fetch` (`https://…`), and HTTPeers (`httpeers://<peer>/<repo>`, smart HTTP over the mesh) through the `GitMesh` adapter (`./api`: `fetch`, `peerUrl`, `token`), which whatever joins the runtime to a mesh provides. A remote's URL is checked before any transport, also one written into `.git/config` by other means: only `http(s)://`, `httpeers://`, `httpeers+git://`, never a path, `file://` or ssh (403). A `token` may be `vault:<key>`, the owner's vault's secret.
- Access: a command reaches `<project>/.git` as the caller may (read for `status`, `diff`, `log`, `branches`; write for the others), so a hidden `.git` answers 404 and a read-only one 403. What it reports is only what the caller sees. A change to the working tree or the index (`commit`, `switch`, `restore`) is refused (403) while the project holds an entry the caller may not write.
- A default path rule: `resource://**/.git` hidden for agents (`agent: true`). The owner grants an agent `.git` with a rule for agents (`{ path: "resource://p/.git", mode: "read", agent: true }`).

## Requires

- Optionally `GitMesh`, for HTTPeers remotes.
- `@statewalker/system.files` (`ProjectFiles`: each project's FilesApi), `@statewalker/system.l10n` (`L10n`): the tokens in its `requires`.
- `@statewalker/core.kernel`, `@statewalker/core.access` (`AuthError`), webrun-vcs (`@statewalker/vcs-commands`, `@statewalker/vcs-store-files`, `@statewalker/vcs-transport`, `@statewalker/vcs-transport-httpeers`).

## Use

An application lists it beside `system.files`; the commands take the project's name. Agents call `org_statewalker_git__status` once the owner grants them `.git`.

## Test

`tests/app.ts` is the fragment's test application: this fragment and what it requires (`system.l10n`, `system.workbench`, `system.files`) in the Node host, driven through the runtime's command API at the edge as alice (the owner), bob (an editor), carol (a viewer) and alice's agent. `tests/history.test.ts`: a repository made by the git CLI round-trips (status, diff and log read it; a commit, branches, switch and restore through the runtime are the CLI's history, `git fsck --strict` holds, and back); a repository the fragment makes in a project the runtime stores; access (an agent's 404 until granted, a member's hidden paths, a viewer). `tests/remotes.test.ts`: push and pull over smart HTTP against the git CLI's own `http-backend` (`tests/http-backend.ts`), a token the server asks for, remotes the CLI sees, and remotes on the host's files refused. `tests/mesh.test.ts`: push and pull over HTTPeers through a stand-in `GitMesh` to a peer serving webrun-vcs' `meshGitHandler` (a member's token may not push to main; no mesh, no reach). `tests/contract.test.ts`: the fragment and its api. `pnpm test`.
