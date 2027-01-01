# @statewalker/fragment.build-bundle

Bundles a server or Worker project: its entry module and everything it imports become one module, with a source map, in the project's output folder. It is a builder for `org.statewalker.build`, running esbuild-wasm (no native binary), so it works on every host.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.build-bundle/state` | workspace | any |  |
| `org.statewalker.build/builder` | workspace | any |  |
| `system.files/nature` | workspace | any |  |

**Halves**

- Server part (its fragment instance): `rpc`, `bundle`.

**Requires**

`system.files/nature` (adapter), `org.statewalker.build/build` (command)
<!-- provides:end -->

- A builder (`Builder`, id `org.statewalker.build-bundle`, "Server bundle"), its state in its own instance (`stateServer`), reached through its own adapter `State` as the runtime (a build is the runtime's own work). Configured by the manifest's entry for it (`BundleConfig`): `entry` (default the first of `DEFAULT_ENTRIES`: `src/worker.ts`, `src/server.ts`, `src/index.ts`, `worker.ts`, `server.ts`, `index.ts`), `out` (default the entry's name with `.js`, in the output folder, its source map beside it), `conditions` (default workerd, worker, browser), `external` (default `cloudflare:*`, `node:*`), `minify`, `npm` (packages from the registry too; by default only the project's `node_modules`), `platform` (default neutral). `entry` and `out` must stay inside the project and its output folder (`insideProject`: no `..`, absolute path, URI or dot folder), else the build does not start and the manifest has the problem.
- The fragment's server part runs esbuild. The runtime half lends it the project's files and the output folder for the time of one bundle.
- Incremental: the entry's task reads the project through a FilesApi that hears every path esbuild asks for, so editing a file the bundle imports bundles it again, editing another file does not, and a module it looked for and missed bundles it again when it appears.
- esbuild's errors and warnings are problems at their file, line and column; a failed bundle keeps the last good output. No entry is the project's problem.
- A nature, "Server bundle": a Worker project (`wrangler.json`, `wrangler.jsonc` or `wrangler.toml` at its root), built with the defaults without naming the builder.
- `./esbuild`: how a host gives it esbuild. On Node esbuild-wasm runs as it is; a Worker's entry (workerd, Cloudflare, CellB) or a page calls `useEsbuild(esbuildFrom({ wasmModule }))` (the Worker imports `esbuild-wasm/esbuild.wasm` as a WASM module) or `esbuildFrom({ wasmURL })` once, before the runtime starts.
- Its builder's title is translated by the sidecar `org.statewalker.build-bundle.l10n` (de, fr, ru).

## Requires

- `@statewalker/fragment.build` (`Builder`, `Build`, `./builder`), `@statewalker/system.files` (`Nature`).
- `@statewalker/webrun-bundler`, `esbuild-wasm`, `@statewalker/webrun-builder`, `@statewalker/webrun-files`.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import buildRuntime from "@statewalker/fragment.build";
import { Build } from "@statewalker/fragment.build/api";
import { server as buildServer } from "@statewalker/fragment.build/server";
import bundleRuntime from "@statewalker/fragment.build-bundle";
import { server as bundleServer } from "@statewalker/fragment.build-bundle/server";
import files from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import { ListFiles, WriteFile } from "@statewalker/system.files/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

// each fragment's two halves are built and loaded apart: pair them (a host's loader does the same)
const build = withServer(buildRuntime, buildServer);
const bundle = withServer(bundleRuntime, bundleServer);
const app = await testApplication([l10n, workbench, withServer(files, filesServer), build, bundle]);
const write = (path: string, text: string) => app.run(WriteFile, { uri: `resource://notes/api/${path}`, text });
await write(".project/manifest.json", JSON.stringify({ name: "api" }));
await write("wrangler.json", "{}");
await write("src/worker.ts", 'import { hello } from "./hello.ts";\nexport default { fetch: () => new Response(hello) };\n');
await write("src/hello.ts", 'export const hello = "hi";\n');
await app.run(Build, { project: "api" }); // { builds: [{ builder: "org.statewalker.build-bundle", state: "ok", … }] }
await app.run(ListFiles, { uri: "resource://notes/api/build" }); // worker.js and worker.js.map
```

An application includes it by listing `org.statewalker.build-bundle` in `Application.fragments`, with `org.statewalker.build`; a host other than Node sets esbuild up in its entry (`./esbuild`).

## Test

`tests/app.ts` is the fragment's test application (its catalog host-free in `tests/app-catalog.ts`).

- `tests/bundle.test.ts`: the entry bundled with its imports (its own modules and a `node_modules` package) into the output folder, the bundle run, its source map; an entry with hundreds of imports; an edit of an imported file bundling again, of another file not; esbuild's error at its file and line, gone when fixed; a missing module that appears; a Worker project's nature; an entry or a bundle path outside the project refused, nothing read or written; a source made narrower than the output folder taking every output away.
- `tests/contract.test.ts`: the fragment contributes its adapter, its builder and its nature, its state in its instance; its runtime half carries no compiler. `tests/l10n.test.ts`: the sidecar.
- `tests/workerd.test.ts`: under `workerd serve`, esbuild's WASM a module of the Worker (`tests/hosts/entry-workerd.ts`).
- `tests/browser.test.ts`: in a headless Chromium page, esbuild-wasm from a URL.

`pnpm test`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`org.statewalker.build`](../org.statewalker.build), [`system.files`](../system.files).
- Used by: [`org.statewalker.build-astro`](../org.statewalker.build-astro), [`org.statewalker.build-fragment`](../org.statewalker.build-fragment), [`org.statewalker.build-tests`](../org.statewalker.build-tests), [`org.statewalker.scripts`](../org.statewalker.scripts), [`org.statewalker.workers`](../org.statewalker.workers), [`apps/code-studio`](../../apps/code-studio), [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
