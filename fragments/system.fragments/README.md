# @statewalker/system.fragments

Shows what a workspace runs, and installs more of it from git repositories, as a Linux distribution
does: the owner lists repositories, searches them, sees everything an install brings and agrees
once. What a fragment needs comes along, in versions that fit together. A repository is an address,
or a folder of any storage of the workspace. A project's own builds are one too, and run as they are
made.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`system.fragments/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `list` | Fragments | read | agent, mcp |  |
| `repositories` | Repositories | read | agent, mcp |  |
| `add-repository` | Add a repository | admin |  | `refused` |
| `remove-repository` | Remove a repository | admin |  | `not-found` |
| `search` | Search for fragments | read | agent, mcp |  |
| `plan` | What an install brings | read | agent, mcp | `unresolved` |
| `install` | Install fragments | admin |  | `unresolved`, `changed`, `refused` |
| `remove` | Remove a fragment | admin |  | `refused` |
| `rollback` | Go back to the previous version | admin |  | `refused` |
| `block` | Block a fragment | admin |  | `refused` |
| `propose` | Propose a fragment | write | agent, mcp |  |
| `proposals` | Proposed fragments | read | agent, mcp |  |
| `dismiss` | Dismiss a proposal | admin |  |  |
| `publish` | Publish a version to a folder | write |  | `refused` |
| `show` | Fragments | read |  |  |

**View types**

`system.fragments/fragments`

**Menu items and keys**

- the settings dialog: Fragments (`show`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `system.fragments/work` | workspace | any |  |
| `system.fragments/builds` | workspace | any |  |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `system.fragments/repositories` | `[]` | no |

**Halves**

- Server part (its fragment instance): `shelf`, `file`, `publish`, `store`, `stored`, `commit`, `release`, `forget`, `places`, `addPlace`, `removePlace`, `proposals`, `propose`, `dismiss`.

**Requires**

`system.l10n/api` (adapter), `system.files/project` (adapter), `runtime/views` (adapter), `system.workbench/api` (adapter), `runtime/fragments` (adapter), `runtime/settings` (adapter)
<!-- provides:end -->

- `repositories` lists where fragments are looked for, in order: the workspace's, its owner's own,
  the application's. `add-repository` adds or moves one. An address (`https://…`) is the owner's own
  by default, a folder (`resource://…`) the workspace's.
- `search` answers the fragments of the repositories, each from the first that has it. `plan` says
  what an install brings: each release with its commit, its size, who needs it and what it may do.
- `install` takes what the plan showed (`approved`) and applies all of it, or nothing. It refuses
  when a repository has something else by then (`changed`). It updates too.
- `rollback` goes back to the version before the last update. `remove` asks on the caller's page
  first, unless `confirm` is false, and keeps the fragment's data, unless `deleteData` is true. What
  came along with it and nothing else needs leaves too.
  `block` keeps a fragment out.
- An **application** is installed the same way, into this workspace: a fragment that brings others,
  with the views it opens and its defaults for their settings.
- `propose` asks the owner to install or remove a fragment. An editor and an agent may do that; only
  the owner's own token changes what runs here.
- `publish` copies a stable version from one folder of repositories to another: the same commit and
  the same tag.
- `wanted` with a `build` names the repository of a project's builds: its newest development build is
  installed, and from then on each new one replaces it without asking.
- The **Fragments** view is one per member. It shows the proposals, the search, what is installed,
  the repositories and, before an install, every release with one answer for all of them. The fragments
  that come with the application are folded into a line with their number; opened, each tells the
  menus and commands it gives. The search finds them too. Someone
  who is not an owner sees the same lists with no actions.
- `FragmentStart` names the command that starts a new fragment, for the view's **New…** button: a
  builder of fragments provides it.
- `FragmentBuilds` is what a builder of fragments writes with, straight into the project's repository
  of builds (`BUILDS_FOLDER`, `.git-dist`).

[Fragments from git repositories](../../docs/reference/fragment-repositories.md) has the rules: what
a repository is, which versions are taken, what the owner agrees to, how long a build is kept.

## Requires

- The runtime's `Fragments`, which runs what is installed: a host with an archive store and a Worker
  Loader ([loading fragments at run time](../../docs/reference/run-time-loading.md)). On another host
  the lists work, and nothing can be installed.
- `Settings`, for the list of repositories, and `Views`.
- `@statewalker/system.files` (`ProjectFiles`), which reads folders with the caller's rights;
  `@statewalker/system.l10n`; `@statewalker/system.workbench`, to ask before removing.
- `@statewalker/vcs-*` in its server part, which reads and writes git without a git program.
- Network access to the servers of the repositories.

## Use

```ts
import {
  AddRepository,
  InstallFragments,
  PlanInstall,
} from "@statewalker/system.fragments/api";

// a git repository, and a folder of a storage mounted as "shelf"
await app.run(AddRepository, { uri: "https://git.example.org/maps.git" });
await app.run(AddRepository, { uri: "resource://shelf/fragments" });

const wanted = [{ id: "org.example.maps", range: "^1.2.0" }];
const { releases } = await app.run(PlanInstall, { wanted });
// each with its version, commit, permissions and `requiredBy`: show them to the owner
await app.run(InstallFragments, {
  wanted,
  approved: releases.map(({ id, version, manifest }) => ({ id, version, manifest })),
});
```

An application includes it by listing `system.fragments` in `Application.fragments`, with
`system.files` and `system.workbench`. Its view opens from the settings. The repositories the
application comes with are the default of its setting:

```ts
settings: { "system.fragments/repositories": ["https://git.example.org/fragments.git"] },
```

The owner's own list is that setting in their profile. The workspace's list is no setting, since an
editor may write those: the owner alone changes it, with `add-repository` and `remove-repository`.

## Test

- `tests/shelf.test.ts` (Node): each kind of repository, made with git's own command line and read
  back: tags over HTTP, `index.json`, folders, bundles, and those that are passed over.
- `tests/app.test.ts` (Node): the order of the repositories, what comes along, what does not fit, who
  may do what, a stable version copied to another folder and checked with git.
- `apps/code-studio`'s `tests/repositories.test.ts`, on workerd and CellB: a fragment and what it
  needs installed from two repositories, updated, taken back and removed, then an application of
  both. Its
  `tests/installs.test.ts`: a project's builds run as they are made.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Core fragments**, layer 5 of 7: the fragments every application runs: files, explorer, workbench, languages, S3, peers.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.build-fragment`](../org.statewalker.build-fragment), [`apps/code-studio`](../../apps/code-studio), [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
