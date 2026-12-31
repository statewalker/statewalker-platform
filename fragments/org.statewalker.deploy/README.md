# @statewalker/fragment.deploy

A project's pages and scripts, deployed: a release of them runs apart from the project it was made
in, with data, variables and schedules of its own. Changing or deleting the project changes nothing
there, until someone deploys it again.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.deploy/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `deploy` | Deploy Project | write | agent, mcp | `not-found`, `not-built`, `nothing`, `uncommitted`, `hidden`, `too-large`, `taken` |
| `list` | List Deployments | read | agent, mcp |  |
| `use-release` | Put a Release in Use | write | agent, mcp | `no-deployment`, `no-release` |
| `remove` | Remove a Deployment | admin |  | `no-deployment` |
| `export` | Export a Deployment | admin |  | `no-deployment`, `bad-folder`, `not-empty` |
| `open` | Open a Deployment | read |  | `no-deployment`, `no-preview` |
| `show` | Deployments | read |  |  |

**View types**

`org.statewalker.deploy/deployments`

**Menu items and keys**

- `run`: Deploy Project (`deploy`)
- View: Deployments (`show`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `system.workbench/help-source` | workspace | any |  |
| `org.statewalker.deploy/instances` | workspace | any |  |
| `system.files/storage-type` | workspace | any |  |
| `org.statewalker.deploy/deployments` | workspace | any |  |

**Halves**

- Server part (its fragment instance): `rpc`, `read`, `next`, `add`, `scripts`, `drop`, `using`, `erase`, `export`, `import`.

**Requires**

`system.l10n/api` (adapter), `system.files/project` (adapter), `runtime/projects` (adapter), `system.files/storage-type` (adapter), `runtime/views` (adapter), `system.workbench/api` (adapter)
<!-- provides:end -->

**A release** holds what the project's build made, the project's files as they were (its scripts read
them) and the scripts as they were built. `deploy` builds the project first, where the application has
builders, and makes no release of a build that failed. Left out are names that begin with a dot,
`node_modules`, and every file that a path rule hides from a member or agent who sees the deployment. A
project that is hidden from one of them as a whole is not deployed (`hidden`): an administrator first
hides the deployment's folder, `resource://deployed/<name>`, from them too. A
release has at most 10,000 files and 200 MB.

**A deployment** is a folder that nobody writes in, `resource://deployed/<name>`, with the files of the
release in use. It is a project of its own, named `<name> (deployed)`, for the scripts' commands and views, so its runs, its log,
its data, its variables, its data sources and its grant are read and set there as for any project. It
starts with none of them. Every member of the runtime sees it, unless a path rule hides its folder.

- **Its page** opens in the preview, with `open` or the view's "Open", and its `http` script answers it.
- **Its schedules:** one that is on in the project when its release first has it is on there. From then
  on it is on or off as someone set it there, whatever later releases bring, new times too. In a runtime
  that was imported they are off, until someone turns them on.
- **Going back,** `use-release`, puts an earlier release in use: its pages, files and scripts. The data,
  the variables and the grant stay as they are. A run in progress finishes on its own version.
- **The releases kept** are the one in use, the last ten others and every stable one.
- **A release names its commit** when the project's folder held just that commit, and its scripts were built from
  it. With `stable`, `deploy` refuses any other.
- **Removing it** erases its releases, data, variables and secrets, data sources, schedules and runs.
  The dialog says how many of each. Unmounting its folder erases nothing, and leaves them out of reach.

**Exported,** with `export` or the view's "Export…", a deployment is a folder that runs without the
platform: `npx wrangler dev`, or CellB with the folder's `serve.mjs`. It holds a Worker, its Durable
Object, the pages as static files, `wrangler.json` and a README that says how to start it, put it online
and set its secrets, whose values are not in it. With `data`, the tables and blobs come along and are put
in place at the first start. The scripts have there what they have here, but for the platform's
commands and the sources that are its folders, which refuse. The Worker has no sign-in, and its page
does not tell why a script failed: its log does. An administrator exports.

Whoever may write in the project deploys it, and whoever may write in the deployment changes its release;
only an administrator removes or exports one. An agent lists the deployments, deploys and changes the
release; the assistant asks its user before each of the last two, even where the user lets it write
unasked. A program that calls the commands with a token of its own is not asked about: it does what its
token allows.

**Where it runs.** An application needs this fragment, `org.statewalker.scripts` for the scripts and
`org.statewalker.preview` for the pages: neither builders, editors nor git. A release comes there with a
runtime's export, which takes the release in use of each deployment, and its data.

- The Deployments view says who can open one: the members of the workspace, and nobody else.

## Requires

- `@statewalker/system.files` (`ProjectFiles`, `StorageTypes`), `system.workbench` (the dialog) and
  `system.l10n`.
- Used where the application has them: `org.statewalker.scripts` (`Releases`), `org.statewalker.preview`,
  `org.statewalker.build` and `org.statewalker.git`.

## Use

```ts
import { Deploy, UseRelease } from "@statewalker/fragment.deploy/api";

const { deployment } = await app.run(Deploy, { project: "tools" });
// { name: "tools", uri: "resource://deployed/tools", release: "1", releases: [{ id: "1", … }], … }
await app.run(SetVariable, { project: deployment.uri, name: "CITY", value: "Lyon" });
await app.run(Deploy, { project: "tools" }); // release 2, the same data
await app.run(UseRelease, { deployment: "tools", release: "1" }); // back
```

## Test

- `tests/deploy.test.ts` (inside workerd): the project changed and deleted, deployed again, going back;
  a page that answers; what is erased; commits and stable releases; who deploys and what is left out;
  the view.
- `tests/templates.test.ts` (inside workerd): each template of "New Project…" as it is, built, answering and
  deployed.
- `tests/hosts/run.ts <host>`: a dashboard and a small API made from their templates, a data source, two
  releases and a restart, on workerd, CellB (Node, Bun and a browser tab) and `wrangler dev`.
- `tests/exported.test.ts` (on Node): an exported folder under `wrangler dev` and CellB, as programs: its
  pages, data, variables, secrets, sources, refusals, and what no request reaches.
- `tests/alone.test.ts` (inside workerd): an exported deployment, with its data, in an application
  without builders or git.
- `tests/sleep.test.ts` (inside workerd): schedules and runs after its instances slept.
- `tests/contract.test.ts`, `tests/l10n.test.ts`: the contract as data, and every text translated.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`org.statewalker.assistant`](../org.statewalker.assistant), [`org.statewalker.build`](../org.statewalker.build), [`org.statewalker.git`](../org.statewalker.git), [`org.statewalker.preview`](../org.statewalker.preview), [`org.statewalker.scripts`](../org.statewalker.scripts), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`apps/code-studio`](../../apps/code-studio), [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
