# @statewalker/fragment.build-astro

Builds an Astro site from a Project's sources into what Astro's Cloudflare build writes: a `wrangler.json`, one Worker module that renders the pages, and the client files. It is a builder for `org.statewalker.build`. It runs the project's own Astro config, so it builds either in an isolated Worker its host loads, or, on a host without a Worker Loader, only where the host trusts its projects' writers.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.build-astro/server` | workspace | any |  |
| `org.statewalker.build/builder` | workspace | any |  |
| `system.files/nature` | workspace | any |  |

**Halves**

- Server part (its fragment instance): `rpc`, `place`, `build`.
- Host bindings (its server part's context): `ctx.loader`.

**Requires**

`system.files/nature` (adapter), `org.statewalker.build/build` (command)
<!-- provides:end -->

- A builder (`Builder`, id `org.statewalker.build-astro`, "Astro site"), its state in its own instance (`stateServer`), reached with the site's build through its own adapter `AstroServer` as the runtime (a build is the runtime's own work), using cellb.dev's astro-builder, vendored in `src/vendor/` (see its `PROVENANCE.md`; MIT).
  - **What it writes** to the manifest's output folder: `wrangler.json`, with `main` → `server/entry.mjs` and `assets` → `client`; `server/entry.mjs`, one Worker module holding Astro's App, its routes and pages; `client/`, which holds `public/` and the client bundles.
  - **When it rebuilds**: it reads the project through a FilesApi that hears every path the build asks for, so editing a page or a component builds the site again, and editing a file the build never read does not; adding or removing a file builds it again (the build finds pages, components and public files by listing folders).
  - **How it replaces a site**: a new site is written before the files the last build wrote and this one did not are removed, so the old site serves meanwhile.
  - **When the build fails**: a failure, such as esbuild's error at its file and line, is a problem, and the last good site stays.
- **Configuration**, from the manifest's entry for it (`AstroConfig`): `npm`, packages from the npm registry after the project's `node_modules` (default true: Astro itself is a package).
- **Where and with whose authority it builds**: the fragment's server part builds the site (`src/site.ts`). The runtime half lends it the project's files and the output folder for the time of one build. The build runs the project's `astro.config.*`, its integrations' hooks and their Vite plugins.
  - **In an isolate, where the host gives a Worker Loader.** The fragment declares one (`bindings: { loader: true }`), and its server part (`src/isolate.ts`) gets it as `ctx.loader`: workerd's and Cloudflare's `worker_loaders`, and CellB's on Node, Bun and in the browser, bound as `LOADER` on the Worker (the Cloudflare deployment binds it on this fragment's Worker by itself). The server part bundles the config with esbuild, which runs none of it, and loads a Worker that holds the builder (cellb.dev's `loaded-builder.ts`, vendored, bundled by `scripts/build-loaded-builder.mjs`), the config, esbuild's and Astro's WebAssembly, and nothing else: its env is empty, so the project's code reaches none of the host's bindings, no Durable Object storage and no files but the project's, which it is sent. It has no network either (`globalOutbound: null`): the host's could lead to localhost and private addresses. Astro's packages come from the npm registry through a function its host gives each build, which reads `https://registry.npmjs.org` and nothing else (`src/registry.ts`); with `npm: false`, not even that. So a site that fetches its content from elsewhere while it builds fails there. There the build needs no trust: the isolate is the boundary. Every file of the project is the site's dependency (the isolate is sent them all).
  - **Else in the realm that builds**, with that realm's authority (on Node, the host's process: its files, environment and builtins; in a page, the building member's). So it builds only on a host whose entry calls `trustProjectCode()` (`./trust`), saying every writer of its projects is trusted with that; elsewhere the build is one problem at the config, and nothing runs. The in-process Node host (`localHost`) has no Worker Loader of its own, so it builds this way. Builds run one at a time, and each restores the globals it set (the working directory, the project's files for the `fs` shim). The realm must evaluate code (a `data:` import) and Astro's compiler (compiler-rs as wasm32-wasi WebAssembly, fetched from the registry) needs a shared WebAssembly memory:
    - Node and CellB allow both.
    - So does a browser page, as long as it is cross-origin isolated. This is the application's `hosting.crossOriginIsolated`, which every host serves. Firefox and Safari share no memory otherwise; Chromium does.
    - workerd and Cloudflare evaluate no code: without a Worker Loader, the build fails with one problem at the config that says so, and writes nothing.
  - esbuild comes from `@statewalker/fragment.build-bundle/esbuild` (`useEsbuild`), as the server bundle's does.
- **A nature**, "Astro site": an `astro.config.mjs`, `.js`, `.ts` or `.mts` at the project's root (`ASTRO_CONFIGS`).
- Its builder's title is translated by the sidecar `org.statewalker.build-astro.l10n` (de, fr, ru).

## Requires

- `@statewalker/fragment.build` (`Builder`, `Build`, `./builder`) and `@statewalker/system.files` (`Nature`); `@statewalker/fragment.build-bundle/esbuild`.
- `@statewalker/webrun-bundler`, `@statewalker/webrun-modules` (the registry), `@statewalker/webrun-files`, `@statewalker/webrun-files-mem`, `esbuild-wasm`, `@napi-rs/wasm-runtime`, `@emnapi/core`, `@emnapi/runtime`.
- Network access to the npm registry while building (Astro's packages and its compiler). The loaded Worker needs none: its host reads the registry for it.
- A Worker Loader from its host, to build without trusting its projects' writers (`LOADER`, core.sdk `bindings`); workerd needs `--experimental` for it.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import buildRuntime from "@statewalker/fragment.build";
import { Build } from "@statewalker/fragment.build/api";
import { server as buildServer } from "@statewalker/fragment.build/server";
import astroRuntime from "@statewalker/fragment.build-astro";
import { server as astroServer } from "@statewalker/fragment.build-astro/server";
import { trustProjectCode } from "@statewalker/fragment.build-astro/trust";
import files from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import { WriteFile } from "@statewalker/system.files/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

trustProjectCode(); // the host's entry: every writer of its projects is trusted
// each fragment's two halves are built and loaded apart: pair them (a host's loader does the same)
const build = withServer(buildRuntime, buildServer);
const astro = withServer(astroRuntime, astroServer);
const app = await testApplication([l10n, workbench, withServer(files, filesServer), build, astro]);
const write = (path: string, text: string) => app.run(WriteFile, { uri: `resource://notes/site/${path}`, text });
await write(".project/manifest.json", JSON.stringify({ name: "site" }));
await write("package.json", JSON.stringify({ type: "module", dependencies: { astro: "7.5.2" } }));
await write("astro.config.mjs", 'import { defineConfig } from "astro/config";\nexport default defineConfig({});\n');
await write("src/pages/index.astro", "<h1>Hi from Astro</h1>\n");
await app.run(Build, { project: "site" }); // { builds: [{ builder: "org.statewalker.build-astro", state: "ok", … }] }
// resource://notes/site/build now holds client/, server/ and wrangler.json
```

An application includes it by listing `org.statewalker.build-astro` in `Application.fragments`, with `org.statewalker.build` (and `org.statewalker.preview` to see the client side). Its Worker binds a Worker Loader as `LOADER` (`worker_loaders` in its wrangler.jsonc, `workerLoader` in a workerd config); on a host without one, a host whose projects' writers are all trusted calls `trustProjectCode()` in its entry, as the example above does on the in-process Node host. The application declares `hosting: { crossOriginIsolated: true }` so that browser pages can build.

## Test

`tests/app.ts` is the fragment's test application (its catalog host-free in `tests/app-catalog.ts`).

- `tests/astro.test.ts` (Node): an Astro project built into Astro's Cloudflare output, its Worker rendering its pages and `public/` copied; without the host's trust, one problem and no project code run; an edit building the site again, and a page that does not compile as a problem with the last good site kept; a page or a public file added building it again; a project with no `astro.config` not built.
- `tests/contract.test.ts`: the fragment contributes its adapter, its builder and its nature, its state in its instance, and declares the Worker Loader; its runtime half carries no compiler. `tests/l10n.test.ts`: the sidecar. `tests/setup.ts` generates the loaded builder's source when no build has.
- `tests/workerd.test.ts`: under `workerd serve`. With a Worker Loader (`tests/hosts/entry-workerd-loader.ts`, `LOADER` bound, `--experimental`), on a host that does not trust its projects' writers: a minimal site built in a loaded Worker (packages from the registry) whose Worker renders its page; and a config that reports what it reaches, which finds its Worker's env (`cloudflare:workers`), the globals and `process.env` empty, no network (its host's own address, a public one), and no credential among the realm's strings (not the host's keys, no token). Without one (`tests/hosts/entry-workerd.ts`): the one problem that says the host evaluates no code, and nothing written.
- `tests/registry.test.ts`: what the host reads for a loaded Worker: the npm registry, no other address, no redirect.
- `tests/browser.test.ts`: a headless Chromium page served cross-origin isolated by the devkit's `servePage` builds a minimal site from its sources (packages from the registry), and its Worker module renders the page.

`pnpm test`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`org.statewalker.build`](../org.statewalker.build), [`org.statewalker.build-bundle`](../org.statewalker.build-bundle), [`system.files`](../system.files).
- Used by: [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
