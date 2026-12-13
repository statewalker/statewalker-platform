# Prototype: one platform model (throwaway)

Branch `prototype/platform-model`, never merged. The findings and what they consolidate are in
[NOTES.md](NOTES.md), the verdicts on the spike ticket statewalker/statewalker-root#747. The model
it tests is statewalker-root's `subjects/platform/research/platform-model-spike.md`: profiles, applications, fragments, app runtimes as Durable Objects, and
Workspace / Project / Resource extended by the adapters fragments contribute.

**The question:** can the five adapter mechanisms, the two porcelain designs, the fragment manifest
formats and the runtime/profile pieces spread over statewalker-platform, statewalker-shared and
the root research collapse into one small model that runs unchanged on workerd and CellB? And,
on that model: can storages (FilesApi backends) be registered per host, and can the UI (an
explorer and editors) be sent by the runtime as A2UI, opening resources by URI rather than files?

## One scenario, twelve checks, four hosts

One scenario ([scenario.mjs](scenario.mjs)) runs on four hosts (in process, workerd, CellB on
Node, CellB in a browser tab) and checks each step:

1. Three app runtimes from one **application template**: `alice/notes`, `bob/notes`, and
   `alice/research` with an overlay that adds the image fragment.
2. A resource written through the files fragment, read as `resource+html://…` and as an outline
   through the markdown fragment's adapters; memoized views recompute after a write.
3. Isolation: Bob's runtime of the same application has its own data.
4. **Settings by scope**: fragment default < application < user profile < workspace (app
   runtime) < project, each answer telling where it came from.
5. What a resource offers depends on its MIME type and on the runtime's fragments
   (`resource+thumb://…?w=256`, `resource+meta://…`).
6. A fragment installed and removed while the runtime runs; its data stays.
7. The **vault**: the profile Durable Object stores only ciphertext; the client unlocks.
8. Laziness: which fragment instances were called since the wake.
9. Sleep (process restart), wake: the configuration, settings and data are back, and an html view
   wakes only the files instance.
10. The **UI comes from the runtime as A2UI**:
    - `explorer/show` lists the projects;
    - opening `resource://notes/readme.md` gives the markdown editor, `todo.txt` the plain one,
      a PNG the image viewer, and a PDF the PDF fragment's viewer;
    - Save writes through `files/content` and sends back the new outline.
11. **Projects on the host's storages**: each FilesApi backend the host registered (`node`, or
    `opfs` and `local`) gets a project mounted, a note created and saved. The file is then read
    back the way the host sees it (`node:fs`, OPFS).
12. Sleep again: the mounted projects and their notes come back.

In the browser run, the page is then driven by clicks:
- open a note, edit it, save, read the outline, create a note;
- open a PDF: the page loads the PDF fragment's client half, and EmbedPDF draws the pages.

Screenshots go to `data/browser.png` and `data/browser-pdf.png`.

## How to run it

```sh
npm install          # workerd 1.20261210.1, @statewalker/cellb 0.26.0, esbuild,
                     # @statewalker/webrun-files{,-node,-browser} 0.12.0, playwright-core 1.63.0,
                     # @embedpdf/snippet 2.15.1 (the PDF viewer, served from web/build/vendor)
npm test             # adapter rules + the scenario in process, with a node folder (node:test)
node run.mjs node    # the scenario, in process (src/local.js), a project in data/node-folder
node run.mjs workerd # on workerd (src/worker.js bundled), restart = process restart
node run.mjs cellb   # on CellB (loadProject over wrangler.jsonc), restart = close and reload
node run.mjs browser # CellB in a headless Chromium tab, restart = reload; then the page by clicks

node run.mjs serve node 8080      # the page for a person: http://127.0.0.1:8080/
node run.mjs serve cellb 8080     #   … with the API on CellB (data in data/serve-cellb)
node run.mjs serve browser 8080   #   … http://127.0.0.1:8080/?host=browser: all of it in the tab
```

Plain ES modules. Three things are bundled:
- workerd's Worker, since workerd resolves no npm packages;
- the browser's Worker, with cellb's `bundleWorkerForBrowser`;
- the page, its CellB worker host and the fragments' client halves, into `web/build`.

`run.mjs` does all three before it needs them.

## Where things live

| File | What it is |
|---|---|
| `ARCHITECTURE.md` | how fragments register adapters and commands, and call each other |
| `src/adapters.js` | `Registry`, `Adaptable`: the one adapter model |
| `src/workspace.js` | `Workspace` / `Project` / `Resource` / `ResourceView`, URIs, memo by version |
| `src/fragment.js` | the fragment format, `contribute()`, `FragmentCell` (the instance) |
| `src/runtime.js` | `RuntimeCell`: the app runtime, its configuration, settings and vault adapters |
| `src/profile.js` | `ProfileCell`: settings and the opaque vault |
| `src/vault-client.js` | the client half of the vault (WebCrypto) |
| `src/kv.js` | the storage port: DO SQLite or a Map |
| `src/worker.js` | three Durable Object shells + a JSON API (`POST /api/<kind>/<method>`); workerd's entry |
| `src/entry-node.js`, `src/entry-browser.js` | the Worker plus the host's FilesApi backends (CellB on Node; CellB in a browser) |
| `src/files-backends.js` | the backend registry and the `kv` backend every host has |
| `src/hosts/` | `node.js` (a folder), `browser.js` (OPFS, a picked folder), `handles.js` (folder handles in IndexedDB) |
| `src/a2ui.js` | A2UI 1.0 message builders, used by commands and editor views |
| `web/` | the page: `a2ui.js` (the renderer), `app.js` (two transports), `cellb-host.js` (CellB in a Dedicated Worker) |
| `src/local.js` | the same cells in one Node process |
| `app/*.js` | declared data: five fragments (files, markdown, image, explorer, pdf) and the application template (`catalog.js`) |
| `app/pdf.client.js` | the PDF fragment's client half: the `PdfViewer` A2UI component, on EmbedPDF |
| `scenario.mjs`, `run.mjs`, `test/` | the runs |

## What will surprise you

- `Cannot find package 'esbuild' imported from …/cellb/dist/project/node-project.js`: CellB
  bundles a project's `main` with esbuild but does not depend on it; it is in `devDependencies` here.
- npm prints `install-scripts … workerd (postinstall)` as skipped: the binary comes from the
  optional `@cloudflare/workerd-linux-64` package anyway; `npx workerd --version` checks it.
- `workerd did not start`: something else holds port 8799.
- Every run starts from empty storage (`data/` is wiped), so the scenario's `create` calls succeed.
- `browserType.launch: Executable doesn't exist at …/chromium_headless_shell-1243/…`:
  playwright-core wants a browser build that is not installed. The run then falls back to the
  machine's Chrome (`channel: "chrome"`). `CHROME=/path/to/chrome` picks one explicitly.
- `Permission for folder "…" not granted (prompt): pick it again`, in the explorer after a
  reload: a picked folder's grant lasts only as long as the page. "Grant folder access again" asks
  again.
- A file changed on a mounted folder by another program shows its old text until the runtime
  sleeps: the runtime memoizes content per resource version and does not watch folders.
- `PDF viewer failed: …` in place of a PDF: the client half could not import
  `build/vendor/embedpdf/embedpdf.js`, or the bytes did not arrive. `run.mjs` copies EmbedPDF at
  every build, and a page served from an old `web/build` lacks it. The first PDF opened loads
  about 7 MB (the viewer and PDFium's wasm); later ones reuse it.
- `serve workerd` is not wired. Run `node run.mjs workerd` once to get `workerd/config.capnp`.
