# @statewalker/fragment.build-fragment

Turns a project that holds a fragment's sources into a commit that a running application can install. It is a builder for `org.statewalker.build`, running esbuild-wasm (no native binary), so a fragment can be written, built and run inside the platform, on every host, without Node or npm. What it builds goes straight into a git repository of its own, with no output folder. An edit rebuilds only the half it belongs to, and a build that fails keeps the last good one.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.build-fragment/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `new` | New Feature (Fragment)… | write |  | `refused` |
| `release` | Build: Make a Stable Version | write |  | `refused` |
| `run-here` | Build: Run It in This Workspace | write |  | `refused` |

**Menu items and keys**

- File: New Feature (Fragment)… (`new`)
- `run`: Make a Stable Version (`release`); Run in This Workspace (`run-here`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.build/project-template` | workspace | any |  |
| `org.statewalker.build/project-template` | workspace | any |  |
| `system.fragments/start` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |
| `org.statewalker.build-fragment/state` | workspace | any |  |
| `org.statewalker.typescript/module-types` | workspace | any |  |
| `org.statewalker.build/builder` | workspace | any |  |

**Default path rules**

- `resource://**/.git-dist`: hidden for agents

**Halves**

- Server part (its fragment instance): `rpc`, `half`, `facts`, `run`, `styles`.
- Host bindings (its server part's context): `ctx.loader`.

**Requires**

`org.statewalker.build/build` (command), `system.fragments/builds` (adapter)
<!-- provides:end -->

The builder has the id `org.statewalker.build-fragment`. A project's manifest names it, with these options:

| Option | Default | What it does |
| --- | --- | --- |
| `shared` | none | The platform modules the host gives to installed fragments. An import of another one is then an error in the build. Without the list, the host finds it out at the install |
| `npm` | `true` | Takes packages that the project's `node_modules` lacks from the npm registry, at the ranges of its `package.json`. `workspace:` and `catalog:` ranges are not understood |

The project follows the layout of a fragment:

| File | Becomes |
| --- | --- |
| `package.json` | The archive's version and package name |
| `src/index.ts` | The runtime half |
| `src/server.ts` | The server half, when `package.json` has a `./server` entry |
| The definition's `client.source` | The client half, and its styles |

Each build is a commit in the project's hidden folder `.git-dist`, a bare git repository that has nothing to do with the sources' own: `fragment.json`, `runtime.js`, and `server.js`, `client.js` and `client.css` when the fragment has them. [Builds of a project](../../docs/reference/fragment-repositories.md#builds-of-a-project) says what stays there and how it runs. [Loading fragments at run time](../../docs/reference/run-time-loading.md#the-manifest) describes the manifest.

- **`new`** (File › New › **New Feature (Fragment)…**, and **New…** in the Fragments view) makes a project from the template it brings: one command in the View menu, a `README.md` with the next steps, and a manifest that names this builder.
- **`run-here`** asks the workspace's owner to run the project's builds here. The owner agrees once, in the Fragments view, and each new build then replaces the one that runs.
- **`release`** builds the project and keeps the result as a stable version, tagged `<id>@<version>`. All the sources have to be committed, and the version's manifest names their commit.
- **It runs the definition alone, and apart.** The built runtime half is loaded in a Worker of its own, with no bindings and no network, which answers what the fragment declares: its commands, what it requires, its admin commands. None of the project's code runs with the host's authority. A definition that fails there, or takes more than 10 s, fails the build, and its Worker is ended. workerd on a server of your own can neither end a Worker nor limit its time: there, a definition with a loop that never ends blocks the process.
- **It reads the id from the text.** The fragment's id and its client half's `source` have to be strings in `src/index.ts` or `src/api.ts`, or constants set to one, else the build says so.
- **The TypeScript editor knows the platform.** Where the application has `org.statewalker.typescript`, an import of `@statewalker/core.sdk` or of a system fragment's `/api` has its types, completions and errors, of the version this builder builds against. A copy in the project's `node_modules` goes first.
- **It installs nothing by itself.** Running the code gives it the runtime's authority, so the runtime's owner decides.

## Requires

- `@statewalker/fragment.build` (`Build`, `Builder`, `./builder`), and `@statewalker/fragment.build-bundle` (`./esbuild`): a host other than Node sets esbuild up in its entry, as for that builder.
- `@statewalker/system.fragments` (`FragmentBuilds`), which writes the repository of builds, and `@statewalker/fragment.git` (`GetStatus`, `ListRemotes`), which says what the sources' last commit is.
- `@statewalker/system.workbench`: its message when a project is no fragment, and its help page (`HelpSource`).
- `@statewalker/core.sdk/archive`: what an archive holds, which the devkit's Node tooling follows too.
- `@statewalker/fragment.typescript` (`PackageTypes`), where the application has it.
- `tailwindcss`, for the styles of a client half, and `@statewalker/webrun-bundler`, `@statewalker/webrun-builder`, `@statewalker/webrun-files`.
- A Worker Loader on the host, to run the definition. Without one the fragment is built, but does not say the commands, the requirements and the declared permissions, and a warning says so.
- To run a build, a host with an archive store and a Worker Loader ([loading fragments at run time](../../docs/reference/run-time-loading.md)).

## Use

Write the fragment as a project and name the builder in its manifest:

```ts
import { Build } from "@statewalker/fragment.build/api";
import { Release, RunHere } from "@statewalker/fragment.build-fragment/api";
import { WriteFile } from "@statewalker/system.files/api";

// app: a test application with this fragment and those it requires
const write = (path: string, text: string) =>
  app.run(WriteFile, { uri: `resource://notes/ping/${path}`, text });

await write(".project/manifest.json", JSON.stringify({
  name: "ping",
  builders: ["org.statewalker.build-fragment"],
}));
await write("package.json", JSON.stringify({ name: "@example/ping", version: "1.0.0" }));
await write("src/api.ts", `
import { declare } from "@statewalker/core.sdk/schema";
export const ID = "org.example.ping";
export const Ping = declare(ID).command("ping", { title: "Ping", access: "read", input: {} });
`);
await write("src/index.ts", `
import { command, defineFragment } from "@statewalker/core.sdk";
import { ID, Ping } from "./api.js";
export default defineFragment({ id: ID, contributes: [command(Ping, async () => "pong")] });
`);

await app.run(Build, { project: "ping" });
// ping/.git-dist has a commit with fragment.json and runtime.js
await app.run(RunHere, { project: "ping" }); // asks the owner to run it here, as it is built

// once the sources are committed to the project's own git repository:
await app.run(Release, { project: "ping" });
// { id: "org.example.ping", version: "1.0.0", commit, source, repository }
```

In the application, both commands are in the Run menu.

`newFragment(name)`, of `@statewalker/fragment.build-fragment/new-fragment`, gives the files of a fragment to start from: commands, a server part, a view and a test.

## Test

`pnpm test`:

- **The build**: the sources of `org.statewalker.hello` give the `fragment.json` that Node's tooling makes, but for the hashes, sizes and commit. A client half gets its styles.
- **Edits**: each half rebuilt alone, a failed half's error at its file and line, the last good build kept.
- **The repository**: each build a commit that git's own tools read and check, the one before it gone, the same build again no new commit; a stable version made of committed sources alone, kept whatever is built after it.
- **A new fragment**: it builds as it is written, and its editor has the platform's types.
- **Refusals**: a computed id, a platform module the host does not share, a project that is no fragment, a definition that fails. None of the project's code runs in the host.

`apps/code-studio`'s `tests/installs.test.ts` builds `org.statewalker.hello` in the application and runs it with the owner's one consent; an edit is built and replaces it, the data kept, on workerd and on CellB.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`org.statewalker.build`](../org.statewalker.build), [`org.statewalker.build-bundle`](../org.statewalker.build-bundle), [`org.statewalker.git`](../org.statewalker.git), [`org.statewalker.typescript`](../org.statewalker.typescript), [`system.files`](../system.files), [`system.fragments`](../system.fragments), [`system.workbench`](../system.workbench).
- Used by: [`apps/code-studio`](../../apps/code-studio), [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
