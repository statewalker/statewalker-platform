# Prototype: one platform model (throwaway)

Branch `prototype/platform-model`, never merged. The findings and what they consolidate are in
[NOTES.md](NOTES.md). The model it tests is the human's note `notes/2026/2026-12/2026-12-12/platform.md`
(statewalker-root): profiles, applications, fragments, app runtimes as Durable Objects, and
Workspace / Project / Resource extended by the adapters fragments contribute.

**The question:** can the five adapter mechanisms, the two porcelain designs, the fragment manifest
formats and the runtime/profile pieces spread over statewalker-platform, statewalker-shared and
the root research collapse into one small model that runs unchanged on workerd and CellB?

## One scenario, nine checks, three hosts

One scenario ([scenario.mjs](scenario.mjs)) runs on three hosts and checks each step:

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

## How to run it

```sh
npm install          # workerd 1.20261210.1, @statewalker/cellb 0.26.0 (+ esbuild, which CellB loads)
npm test             # adapter rules + the scenario in process (node:test)
node run.mjs node    # the scenario, in process (src/local.js)
node run.mjs workerd # on workerd, generated workerd/config.capnp, restart = process restart
node run.mjs cellb   # on CellB (loadProject over wrangler.jsonc), restart = close and reload
```

No build step: plain ES modules, the same files on Node, workerd and CellB.

## Where things live

| File | What it is |
|---|---|
| `src/adapters.js` | `Registry`, `Adaptable`: the one adapter model |
| `src/workspace.js` | `Workspace` / `Project` / `Resource` / `ResourceView`, URIs, memo by version |
| `src/fragment.js` | the fragment format, `contribute()`, `FragmentCell` (the instance) |
| `src/runtime.js` | `RuntimeCell`: the app runtime, its configuration, settings and vault adapters |
| `src/profile.js` | `ProfileCell`: settings and the opaque vault |
| `src/vault-client.js` | the client half of the vault (WebCrypto) |
| `src/kv.js` | the storage port: DO SQLite or a Map |
| `src/worker.js` | three Durable Object shells + a JSON API (`POST /api/<kind>/<method>`) |
| `src/local.js` | the same cells in one Node process |
| `app/*.js` | declared data: three fragments and the application template (`catalog.js`) |
| `scenario.mjs`, `run.mjs`, `test/` | the runs |

## What will surprise you

- `Cannot find package 'esbuild' imported from …/cellb/dist/project/node-project.js`: CellB
  bundles a project's `main` with esbuild but does not depend on it; it is in `devDependencies` here.
- npm prints `install-scripts … workerd (postinstall)` as skipped: the binary comes from the
  optional `@cloudflare/workerd-linux-64` package anyway; `npx workerd --version` checks it.
- `workerd did not start`: something else holds port 8799.
- Every run starts from empty storage (`data/` is wiped), so the scenario's `create` calls succeed.
