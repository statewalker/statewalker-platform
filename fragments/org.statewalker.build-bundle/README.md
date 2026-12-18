# @statewalker/fragment.build-bundle

The fragment `org.statewalker.build-bundle`: a builder of server bundles for `org.statewalker.build` (statewalker/statewalker-root#859, the projects ADR's decision 11): a project's entry module bundled with everything it imports into one module, by webrun-bundler on esbuild-wasm.

## Provides

- A builder (`Builder`, id `org.statewalker.build-bundle`, "Server bundle"), its state in its own instance (`stateServer`). Configured by the manifest's entry for it (`BundleConfig`): `entry` (default the first of `src/worker.ts`, `src/server.ts`, `src/index.ts`, `worker.ts`, `server.ts`, `index.ts`), `out` (default the entry's name with `.js`, in the output folder, with its source map beside it), `conditions` (default workerd, worker, browser), `external` (default `cloudflare:*`, `node:*`), `minify`, `npm` (packages from the registry too; by default only the project's `node_modules`), `platform` (default neutral). `entry` and `out` must stay inside the project and its output folder (`insideProject`: no `..`, absolute path, URI or dot folder), else the build does not start and the manifest has the problem.
- Incremental: the entry's task reads the project through a FilesApi that hears every path esbuild asks for, and reads each from the engine's sources, so editing a file the bundle imports bundles it again, editing another file does not, and a module it looked for and missed bundles it again when it appears.
- esbuild's errors and warnings as problems at their file, line and column; a failed bundle keeps the last good output. No entry is the project's problem.
- A nature, `org.statewalker.build-bundle` ("Server bundle"): a Worker project (`wrangler.json`, `wrangler.jsonc` or `wrangler.toml` at its root).
- `./esbuild`: how a host gives it esbuild. On Node esbuild-wasm runs as it is; a Worker's entry (workerd, Cloudflare, CellB) or a page calls `useEsbuild(esbuildFrom({ wasmModule }))` (the Worker imports `esbuild-wasm/esbuild.wasm` as a WASM module) or `esbuildFrom({ wasmURL })` once, before the runtime starts.
- Its builder's title translated by the sidecar `org.statewalker.build-bundle.l10n` (de, fr, ru).

## Requires

- `@statewalker/fragment.build` (`Builder`, `Build`, `./builder`), `@statewalker/system.files` (`Nature`): the tokens in its `requires`.
- `@statewalker/webrun-bundler`, `esbuild-wasm`, `@statewalker/webrun-builder`, `@statewalker/webrun-files`.

## Use

An application lists it with `org.statewalker.build`; a host other than Node sets esbuild up in its entry (`./esbuild`). A project names it in its manifest's `builders`, or is a Worker project.

## Test

`tests/app.ts` is the fragment's test application (host-free catalog in `tests/app-catalog.ts`). `tests/bundle.test.ts`: the entry bundled with its own modules and a `node_modules` package (the bundle run), its source map; an edit of an imported file bundling again, of another file not; esbuild's error at its file and line, gone when fixed; a missing module that appears; a Worker project's nature; an entry or a bundle path outside the project refused, nothing read or written. `tests/contract.test.ts`, `tests/l10n.test.ts`. Hosts: `tests/workerd.test.ts` under `workerd serve`, esbuild's WASM a module of the Worker (`tests/hosts/entry-workerd.ts`); `tests/browser.test.ts` in a headless Chromium page, esbuild-wasm from a URL. `pnpm test`.
