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
- The service (`src/service.ts`, host-free), built on TypeScript's JavaScript API. It uses `typescript-js`, the 6.x line, because the catalog's `typescript` is the native 7.x compiler, which has no language service to import.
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
- `typescript-js`, `@codemirror/autocomplete`, `@codemirror/lint`, `@codemirror/view`, `@codemirror/state`.

## Use

An application lists the fragment in its catalog, and its host's entry gives the libraries: `useTypeScriptLibs(nodeLibs)` on Node, or `useTypeScriptLibs(fetchLibs(new URL("typescript/", location.href)))` in a tab whose build copies `typescript-js/lib/lib.*.d.ts` to `typescript/`. A TypeScript or JavaScript file then opens in its editor, and agents get the four reads as tools.

## Test

- `tests/service.test.ts`: the service on its own, covering symbols, diagnostics (types, syntax, a package's module against a missing file), completions, quick info, definitions (a project file and a library), changed and removed files, `tsconfig.json`, JSX, and a file it does not have.
- `tests/commands.test.ts`: the commands on the fragment's test application (`tests/app.ts`). It covers:
  - the owner's answers, and an unsaved text answered but not written;
  - a write followed, and completions;
  - the project's folder, so a file outside it is not in it;
  - a member a file is hidden from: not in their program, and refused exactly as a missing file;
  - an agent's path rules, and completions not offered to an agent;
  - a stranger;
  - a host without libraries.
- `tests/editor.test.ts`: the editor on a test application (`core.host.node/testing`'s `testApplication`). A TypeScript file opens in it and saves; JavaScript and JSX open in it while JSON keeps the text editor; a member who may only read cannot save.
- `tests/client.test.ts` (jsdom): completions, problems, hover and definitions through a fake runtime; failures as nothing; the component's draft and Mod-S.
- `tests/contract.test.ts`, `tests/l10n.test.ts`.

Run them with `pnpm test`.
