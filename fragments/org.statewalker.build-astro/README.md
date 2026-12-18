# @statewalker/fragment.build-astro

The fragment `org.statewalker.build-astro` is a builder of Astro sites for `org.statewalker.build` (statewalker/statewalker-root#859, the projects ADR's decisions 11 and 14). It builds an Astro project from its sources into what Astro's Cloudflare build writes, using cellb.dev's astro-builder, vendored in `src/vendor/` (see its `PROVENANCE.md`; MIT).

## Provides

- A builder (`Builder`, id `org.statewalker.build-astro`, "Astro site"), its state in its own instance (`stateServer`).
  - **What it writes** to the manifest's output folder:
    - `wrangler.json`, with `main` → `server/entry.mjs` and `assets` → `client`;
    - `server/entry.mjs`, one Worker module holding Astro's App, its routes and pages;
    - `client/`, which holds `public/` and the client bundles.
  - **When it rebuilds**: the site's task is its config's. It reads the project through a FilesApi that hears every path the build asks for, so editing a page or a component builds the site again, and editing a file the build never read does not; adding or removing a file builds it again (the build finds pages, components and public files by listing folders).
  - **How it replaces a site**: a new site is written before the files the last build wrote and this one did not are removed, so the old site serves meanwhile.
  - **When the build fails**: a failure, such as esbuild's error at its file and line, is a problem, and the last good site stays.
- **Configuration**, from the manifest's entry for it (`AstroConfig`): `npm`, packages from the npm registry after the project's `node_modules` (default true: Astro itself is a package).
- **Where and with whose authority it builds** (statewalker-platform#413): the build runs the project's `astro.config.*`, its integrations' hooks and their Vite plugins.
  - **In an isolate, where the host gives a Worker Loader.** The fragment declares one (`bindings: { loader: true }`), and its server half (`src/isolate.ts`) gets it as `ctx.loader`: workerd's and Cloudflare's `worker_loaders`, and CellB's on Node, Bun and in the browser, bound as `LOADER` on the Worker (the Cloudflare deployment binds it on this fragment's Worker by itself). The server half bundles the config with esbuild, which runs none of it, and loads a Worker that holds the builder (cellb.dev's `loaded-builder.ts`, vendored, bundled by `scripts/build-loaded-builder.mjs`), the config, esbuild's and Astro's WebAssembly, and nothing else: its env is empty, so the project's code reaches none of the host's bindings, no Durable Object storage and no files but the project's, which it is sent. It reaches the network (Astro's packages come from the npm registry). There the build needs no trust: the isolate is the boundary. Every file of the project is the site's dependency (the isolate is sent them all).
  - **Else in the realm that builds**, with that realm's authority (on Node, the runtime's process: its files, environment and builtins; in a page, the building member's). So it builds only on a host whose entry calls `trustProjectCode()` (`./trust`), saying every writer of its projects is trusted with that; elsewhere the build is one problem at the config, and nothing runs. The in-process Node host (`localHost`) has no Worker Loader of its own, so it builds this way. Builds run one at a time, and each restores the globals it set (the working directory, the project's files for the `fs` shim). The realm must evaluate code (a `data:` import) and Astro's compiler (compiler-rs as wasm32-wasi WebAssembly, fetched from the registry) needs a shared WebAssembly memory:
    - Node and CellB allow both.
    - So does a browser page, as long as it is cross-origin isolated. This is the application's `hosting.crossOriginIsolated`, which every host serves. Firefox and Safari share no memory otherwise; Chromium does.
    - workerd and Cloudflare evaluate no code: without a Worker Loader, the build fails with one problem at the config that says so, and writes nothing.
  - esbuild comes from `@statewalker/fragment.build-bundle/esbuild` (`useEsbuild`), as the server bundle's does.
- **A nature**, `org.statewalker.build-astro` ("Astro site"): an `astro.config.mjs`, `.js`, `.ts` or `.mts` at the project's root.
- Its builder's title is translated by the sidecar `org.statewalker.build-astro.l10n` (de, fr, ru).

## Requires

- `@statewalker/fragment.build` (`Builder`, `Build`, `./builder`) and `@statewalker/system.files` (`Nature`): the tokens in its `requires`. `@statewalker/fragment.build-bundle/esbuild`.
- `@statewalker/webrun-bundler`, `@statewalker/webrun-modules` (the registry), `@statewalker/webrun-files`, `@statewalker/webrun-files-mem`, `esbuild-wasm`, `@napi-rs/wasm-runtime`, `@emnapi/core`, `@emnapi/runtime`.
- Network access to the npm registry while building (Astro's packages and its compiler), from the loaded Worker too.
- A Worker Loader from its host, to build without trusting its projects' writers (`LOADER`, core.kernel `bindings`); workerd needs `--experimental` for it.

## Use

An application lists it with `org.statewalker.build`; its Worker binds a Worker Loader as `LOADER` (`worker_loaders` in its wrangler.jsonc, `workerLoader` in a workerd config), or, on a host without one, a host whose projects' writers are all trusted calls `trustProjectCode()` (`@statewalker/fragment.build-astro/trust`) in its entry; the application declares `hosting: { crossOriginIsolated: true }` so that browser pages can build, and adds `org.statewalker.preview` to see the client side. A project holds an `astro.config.*`, or names the builder in its manifest's `builders`.

## Test

`tests/app.ts` is the fragment's test application (its catalog, host-free, is in `tests/app-catalog.ts`).

- `tests/astro.test.ts` (Node):
  - an Astro project built into Astro's Cloudflare output, its Worker rendering its pages and `public/` copied;
  - an edit building the site again;
  - a page or a public file added building it again;
  - without the host's trust, one problem and no project code run;
  - a page that does not compile as a problem, with the last good site kept;
  - a project with no `astro.config` not built.
- `tests/contract.test.ts` (with the Worker Loader it declares) and `tests/l10n.test.ts`. `tests/setup.ts` generates the loaded builder's source when no build has.
- Hosts:
  - `tests/workerd.test.ts`: under `workerd serve`. With a Worker Loader (`tests/hosts/entry-workerd-loader.ts`, `LOADER` bound, `--experimental`), on a host that does not trust its projects' writers: a minimal site built in a loaded Worker (packages from the registry) whose Worker renders its page; and a config that reports what it reaches, which finds its Worker's env (`cloudflare:workers`), the globals and `process.env` empty, and no credential among the realm's strings (not the host's keys, no token). Without one (`tests/hosts/entry-workerd.ts`): the one problem that says the host evaluates no code, and nothing written.
  - `tests/browser.test.ts`: the acceptance, "Astro builds where the page is cross-origin isolated". A headless Chromium page served cross-origin isolated by the devkit's `servePage` builds a minimal site from its sources (packages from the registry), and its Worker module renders the page.

`pnpm test`.
