# @statewalker/fragment.typescript

The fragment `org.statewalker.typescript`: TypeScript's language service over a project's files as the caller sees them (symbols, diagnostics, completions, quick info, definitions), its commands for people, editors, agents and MCP, and the TypeScript editor, CodeMirror with completions, problems and hover from it, as its client half (statewalker-root#860).

The projects ADR's decision 12 says there is no symbol index: the code studio's editor gets symbols from its TypeScript language service. This is that service.

## Provides

- Commands (`@statewalker/fragment.typescript/api`), each taking a file by URI and answering as the caller sees the project that holds it. A position is an `offset`, or a 1-based `line` and `column`. `text` is an editor's unsaved text of the file.
  - `org.statewalker.typescript/symbols`: a file's declarations, nested and in file order (its outline). For agents and MCP.
  - `/diagnostics`: syntax and type errors against the project. For agents and MCP.
  - `/quick-info`: the type and documentation of the symbol at a position. For agents and MCP.
  - `/definition`: where the symbol at a position is declared, as the file's `uri` or TypeScript's library (`lib`). For agents and MCP.
  - `/completions`: what may be typed at a position, and where the word being typed starts (`from`). For editors only, not for agents.
- The service (`src/service.ts`, host-free), built on TypeScript's JavaScript API.
  - **Two TypeScript versions.** The fragment depends on `typescript-js`, an alias pinned exactly to `npm:typescript@6.0.3` by its own catalog entry (external dependencies go through the catalog), used by this fragment alone. 6.x is the last line with a JavaScript language service. The catalog's `typescript` (7.x, used by every package's `tsc` and builds) is the native compiler, which has no language service to import, and it is left as it is.
  - TypeScript is loaded on the first request, never when the runtime starts. While it evaluates, it is told it is not on Node (`src/not-node.ts`): a Worker's bundle otherwise makes it build Node's `sys` and call modules the Worker lacks. The service never uses `sys`.
  - The project's code and its `tsconfig.json` are held in memory. The options a project's `tsconfig.json` sets win over the defaults: ES2022 with the DOM, bundler resolution, JSX, strict.
  - A package's module (`import "preact"`) is not resolved, because the project's `node_modules` is not read, so it is not reported as an error. A missing file of the project is reported.
- **Per caller:** a file's project is the folder holding `.project/manifest.json` above it (or a declared one), else its mount's root.
  - Its code files are re-read only when the change stream says the project changed, and then only the files whose size or time moved.
  - Each caller's service gets only the files the caller may read under their path rules, an agent's included. A hidden file is neither in their program nor named in an answer, and it is refused (404) exactly as a missing file is.
  - One service is kept per caller and project, for the last eight.
- An `Editor` for `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs` and `.cjs`, ranked above the files fragment's text editor. It is the view type `org.statewalker.typescript/editor`, drawn by `TypeScriptEditor`.
  - It works like the text editor: the text is a shared draft, and Save (or a pause in typing) writes it through `FileContent`. Save is refused to a member who may only read.
- Client half (`client/client.ts`): `TypeScriptEditor` is the files fragment's CodeMirror (`./code-editor`) with:
  - completions as one types;
  - problems underlined and in the gutter;
  - the type under the pointer;
  - F12 or Mod-click to a definition (in this file, or by opening the other file).

  Each is one of the commands above, run with the editor's unsaved text. A command that fails gives no completion, never an error.
- `./libs`: how a host gives TypeScript's libraries (`lib.es2022.full.d.ts` and what it references).
  - Call `useTypeScriptLibs(loader)` once in the host's entry: `fetchLibs(url)` where a build copied them beside the page (`typescript-js/lib/lib.*.d.ts`).
  - Without a loader, the commands say there is no language service on this host.
- `./node`: `nodeLibs`, the libraries read from the `typescript-js` package.
- Its texts are translated by the sidecar `org.statewalker.typescript.l10n` (de, fr, ru).

## Requires

- `@statewalker/system.files`: `FileContent`, `ProjectChanges` and `ProjectFiles`, plus `OpenResource` and `./code-editor` in the client.
- `@statewalker/system.l10n`: `L10n`.
- The tokens in its `requires`: `FileContent`, `L10n`, `ProjectChanges`.
- `@statewalker/core.kernel` (`Access`, `Projects`, with `./a2ui` and `./client`), `@statewalker/core.access` (`AuthError`).
- `typescript-js` (`npm:typescript@6.0.3`), `@codemirror/autocomplete`, `@codemirror/lint`, `@codemirror/view`, `@codemirror/state`.

## Use

**Hosts.** TypeScript runs in the runtime: the server half, in the fragment's commands. It never runs on the page, which only draws the editor. Per host:

- **Node:** the libraries come from the package (`./node`).
- **Browser host:** the runtime runs in the tab's worker, which fetches the libraries the build copied beside the page.
- **workerd and Cloudflare:** the Worker fetches the libraries from where the application serves them. `tests/workerd.test.ts` bundles the fragment's test application with TypeScript, minified: about 3.8 MB raw and 1.1 MB gzipped, within Cloudflare's limits (3 MB gzipped on the free plan, 10 MB paid). It then answers per caller under `workerd serve`. A service holds the project and the libraries in memory, tens of MB for a web project, against a Worker's 128 MB.

An application lists the fragment in its catalog, and its host's entry gives the libraries: `useTypeScriptLibs(nodeLibs)` on Node, or `useTypeScriptLibs(fetchLibs(new URL("typescript/", location.href)))` in a tab whose build copies `typescript-js/lib/lib.*.d.ts` to `typescript/`. A TypeScript or JavaScript file then opens in its editor, and agents get the four reads as tools.

## Test

- `tests/service.test.ts`: the service on its own, covering symbols, diagnostics (types, syntax, a package's module against a missing file), completions, quick info, definitions (a project file and a library), changed and removed files, `tsconfig.json`, JSX, and a file it does not have.
- `tests/commands.test.ts`: the commands on the fragment's test application (`tests/app.ts`). It covers:
  - the owner's answers, and an unsaved text answered but not written;
  - a write followed, and completions;
  - the project's folder, so a file outside it is not in it;
  - a member a file is hidden from, through an import. Its type, documentation, exports and file appear in no diagnostic, quick info, definition or completion. The owner gets them all, which shows the probes ask the right questions. A direct request for the file is refused exactly as a missing file is;
  - an agent's path rules, and completions not offered to an agent;
  - a stranger;
  - a host without libraries;
  - a `tsconfig.json` with a target and no `lib` (that target's libraries), and with a `lib`.
- `tests/editor.test.ts`: the editor on a test application (`core.host.node/testing`'s `testApplication`). A TypeScript file opens in it and saves; JavaScript and JSX open in it while JSON keeps the text editor; a member who may only read cannot save.
- `tests/client.test.ts` (jsdom): completions, problems, hover and definitions through a fake runtime; failures as nothing; the component's draft and Mod-S.
- `tests/workerd.test.ts`: the test application bundled as a Worker (Rolldown, minified), its gzipped size within Cloudflare's limit, and under `workerd serve` with the libraries fetched from the loopback. It covers symbols, diagnostics and definitions, a member's hidden file, and an agent.
- `tests/contract.test.ts`, `tests/l10n.test.ts`.

Run them with `pnpm test`.
