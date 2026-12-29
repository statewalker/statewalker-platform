# @statewalker/fragment.build-fragment

Turns a project that holds a fragment's sources into an archive that a running application can install. It is a builder for `org.statewalker.build`, running esbuild-wasm (no native binary), so a fragment can be written, built and installed inside the platform, on every host, without Node or npm. An edit rebuilds only the half it belongs to, and a build that fails keeps the last good archive.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.build-fragment/state` | workspace | any |  |
| `org.statewalker.build/builder` | workspace | any |  |

**Halves**

- Server part (its fragment instance): `rpc`, `half`, `facts`, `run`, `styles`.
- Host bindings (its server part's context): `ctx.loader`.

**Requires**

`org.statewalker.build/build` (command)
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

The archive is the folder `archive` of the project's output folder: `fragment.json`, `runtime.js`, and `server.js`, `client.js` and `client.css` when the fragment has them. [Loading fragments at run time](../../docs/reference/run-time-loading.md#the-manifest) describes the manifest.

- **It runs the definition alone, and apart.** The built runtime half is loaded in a Worker of its own, with no bindings and no network, which answers what the fragment declares: its commands, what it requires, its admin commands. None of the project's code runs with the host's authority. A definition that fails there fails the build.
- **It reads the id from the text.** The fragment's id and its client half's `source` have to be strings in `src/index.ts` or `src/api.ts`, or constants set to one, else the build says so.
- **It installs nothing.** Installing runs the code with the runtime's authority, so it stays a step of the runtime's owner.

## Requires

- `@statewalker/fragment.build` (`Build`, `Builder`, `./builder`), and `@statewalker/fragment.build-bundle` (`./esbuild`): a host other than Node sets esbuild up in its entry, as for that builder.
- `@statewalker/core.sdk/archive`: what an archive holds, which the devkit's Node tooling follows too.
- `tailwindcss`, for the styles of a client half, and `@statewalker/webrun-bundler`, `@statewalker/webrun-builder`, `@statewalker/webrun-files`.
- A Worker Loader on the host, to run the definition. Without one the archive is built, but does not say the commands, the requirements and the declared permissions, and a warning says so.
- To install the archive, a host with an archive store and a Worker Loader ([loading fragments at run time](../../docs/reference/run-time-loading.md)).

## Use

Write the fragment as a project and name the builder in its manifest:

```ts
import { Build } from "@statewalker/fragment.build/api";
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
// build/archive/fragment.json and build/archive/runtime.js
```

The runtime's owner then reads `fragment.json` and the modules it names, and calls `uploadArchive({ manifest, files })` and `install("org.example.ping")` on the runtime. After an edit, `upgradeFragment("org.example.ping")` takes the new archive and keeps the data.

## Test

`pnpm test`:

- **The archive**: the sources of `org.statewalker.hello` give the `fragment.json` that Node's tooling makes, but for the hashes, sizes and commit. A client half gets its styles.
- **Edits**: each half rebuilt alone, a failed half's error at its file and line, the last good archive kept.
- **Refusals**: a computed id, a platform module the host does not share, a project that is no fragment, a definition that fails. None of the project's code runs in the host.

`apps/code-studio`'s `tests/installs.test.ts` builds `org.statewalker.hello` in the application, installs it, runs its command and upgrades it after an edit, on workerd and on CellB.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`org.statewalker.build`](../org.statewalker.build), [`org.statewalker.build-bundle`](../org.statewalker.build-bundle), [`system.files`](../system.files).
- Used by: [`apps/code-studio`](../../apps/code-studio).
<!-- layer:end -->
