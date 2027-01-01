# @statewalker/fragment.typescript

TypeScript's language service for the files of a Project: symbols, problems, completions, type information, definitions, references, renaming and formatting, for editors, people, agents and MCP. It also gives TypeScript and JavaScript files an editor with completions, underlined problems and hover, and it answers each caller only from the files they may read.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.typescript/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `symbols` | Symbols | read | agent, mcp | `no-libs` |
| `diagnostics` | Problems | read | agent, mcp | `no-libs` |
| `completions` | Completions | read |  | `no-libs` |
| `quick-info` | Quick Info | read | agent, mcp | `no-libs` |
| `definition` | Go to Definition | read | agent, mcp | `no-libs` |
| `references` | Find References | read | agent, mcp | `no-libs` |
| `rename` | Rename Symbol | write | agent, mcp | `no-libs`, `not-a-name`, `no-rename`, `changed` |
| `format` | Format Document | read |  | `no-libs` |
| `lsp` | Language Server Request | read |  | `no-libs`, `no-method` |

**View types**

`org.statewalker.typescript/editor`

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.typescript/work` | workspace | any |  |
| `org.statewalker.typescript/editor` | resource | ..ts, ..tsx, ..mts, ..cts, ..js, ..jsx, ..mjs, ..cjs | `editor` |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `org.statewalker.typescript/package-types` | `true` | Get the types of npm packages (boolean, group `org.statewalker.typescript`) |

**Halves**

- Server part (its fragment instance): `work`, `types`.
- Client half (`../client/client.ts`): the components `TypeScriptEditor`.

**Requires**

`system.files/content` (adapter), `system.l10n/api` (adapter), `system.files/changes` (adapter)
<!-- provides:end -->

There is no symbol index in the platform: the code studio's editor gets symbols from this service.

- Its commands each take a file by URI and answering and answer as the caller sees the Project that holds it. A position is an `offset`, or a 1-based `line` and `column`. `text` is an editor's unsaved text of the file.
  - `symbols`: a file's declarations, nested and in file order (its outline). For agents and MCP.
  - `diagnostics`: syntax and type errors against the project. For agents and MCP.
  - `quick-info`: the type and documentation of the symbol at a position. For agents and MCP.
  - `definition`: where the symbol at a position is declared, as the file's `uri`, or by its name in TypeScript's libraries or a package (`lib`). For agents and MCP.
  - `references`: where the symbol at a position is used, with each line's text. For agents and MCP.
  - `rename`: gives the symbol at a position another name in every file that uses it: all of them or none, and refused when one of them may not be written by the caller.
  - `format`: a text formatted, with the file's own indentation. It writes nothing.
  - `completions`: what may be typed at a position, and where the word being typed starts (`from`). For editors only, not for agents.
- The service (`src/service.ts`, host-free), built on TypeScript's JavaScript API.
  - **Two TypeScript versions.** The fragment depends on `typescript-js`, an alias pinned exactly to `npm:typescript@6.0.3` by its own catalog entry (external dependencies go through the catalog), used by this fragment alone. 6.x is the last line with a JavaScript language service. The catalog's `typescript` (7.x, used by every package's `tsc` and builds) is the native compiler, which has no language service to import, and it is left as it is.
  - It runs in the server part, the fragment's own instance. The runtime half reads the project, keeps the files the caller sees and sends them there: all of them once, then only what changed. Nothing of them is stored; after a sleep they are sent again.
  - TypeScript is loaded on the first request, never when the instance starts. While it evaluates, it is told it is not on Node (`src/not-node.ts`): a Worker's bundle otherwise makes it build Node's `sys` and call modules the Worker lacks. The service never uses `sys`.
  - The project's code and its `tsconfig.json` are held in memory. The options a project's `tsconfig.json` sets win over the defaults: ES2022 with the DOM, bundler resolution, JSX, strict.
- **Types of npm packages** (`src/packages.ts`, `src/specifiers.ts`). An import of a package has its completions, types and errors, though nothing is installed.
  - They come from the project's own `node_modules` when the package is there, as the caller sees it; else from a fragment that knows them (`ModuleTypes`: the fragment builder has the platform's own packages); else from the npm registry, in one archive per package, of which only the declarations and the `package.json` are kept.
  - An import names a package as Node does (`preact/hooks`), with `npm:` (`npm:preact@10`) or at `https://esm.sh/`. The version is the import's, else the one a `package.json` above the file asks for, else the latest. TypeScript resolves the import by its own rules, `exports` included, and the packages those types import are taken too.
  - A package without types has those of `@types/<name>`, at its major version. An import of a Node module (`node:fs`) brings `@types/node`; a file with JSX, those of its runtime (`react`, or the `jsxImportSource` of `tsconfig.json`); and the `types` of `tsconfig.json` their packages, `@cloudflare/workers-types` for one.
  - Completions, symbols and formatting never wait for them. The other questions wait up to 6 seconds, and are then answered with what there is.
  - An import is an error when the registry has no such package and no `package.json` lists it, or when the package has no such file. One whose types are missing (no types, a workspace's package, a registry not reached) is not.
  - Limits: 10 MB per archive, 6 million characters of declarations per package and 16 million per project; an archive may unpack to 150 MB, and is read as it comes, keeping only what is needed, two at once. An import of a package over them says so, as a notice.
  - A package is there at one version: the one the project's files or its `package.json` ask for, followed when they ask for another. One installed in `node_modules` later takes the place of the registry's.
  - They are kept in the server part's memory, for all its projects, and taken again after a sleep.
  - The setting `package-types` (on by default) turns the registry off: it learns the names of the packages a project imports. `useTypesRegistry(url)` of `./libs`, in a host's entry, names a mirror.
- What a build wrote (the manifest's output folder) is no source of the project: its JavaScript declares nothing twice.
- **Per caller:** a file's project is the folder holding `.project/manifest.json` above it (or a declared one), else its mount's root.
  - Its code files are re-read only when the change stream says the project changed, and then only the files whose size or time moved.
  - Each caller's service gets only the files the caller may read under their path rules, an agent's included. A hidden file is neither in their program nor named in an answer, and it is refused (404) exactly as a missing file is.
  - One service is kept per caller and project, for the last eight.
- Help for code inside another file, such as a cell of a note: `lsp` takes a `language` with the `text`, and reads it as a module beside the file. Its client half gives system.files' `./code-help` completions, types and problems from it, asked with the code that runs around the piece (`typeScriptHelp`).
- An `Editor` for `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs` and `.cjs`, ranked above the files fragment's text editor. It is the view type `org.statewalker.typescript/editor`, drawn by `TypeScriptEditor`.
  - It works like the text editor: the text is a shared draft, and Save (or a pause in typing) writes it through `FileContent`. Save is refused to a member who may only read.
- Client half (`client/client.ts`): `TypeScriptEditor` is the files fragment's CodeMirror (`./code-editor`) with this service as its language server (`./language-server` of the files fragment):
  - completions as one types, and the parameters of the call being typed;
  - problems underlined, their count in the status bar, and F8 (Shift+F8) to the next (the one before);
  - the type under the pointer;
  - F12, Mod-click or Edit > Go to Definition to a definition (in this file, or by opening the other file);
  - Shift+F12, the references to pick from; F2, a new name for the symbol; Shift+Alt+F, the text formatted;
  - breakpoints (F9, or a click beside the line's number), which the preview stops at.

  The server is the command `lsp`, run with the editor's unsaved text; a new name is the command `rename`. One that fails gives no answer, never an error.
- `lsp` (`src/lsp.ts`): one request of the Language Server Protocol about one file, answered from the same service and by the same rights as the other commands. For editors only, not for agents. It keeps nothing between two requests: each brings the text. It answers `textDocument/completion`, `hover`, `signatureHelp`, `definition`, `references`, `formatting` and `diagnostic`.
- `./libs`: how a host gives TypeScript's libraries (`lib.es2022.full.d.ts` and what it references).
  - Call `useTypeScriptLibs(loader)` once in the host's entry: `fetchLibs(url)` where a build copied them beside the page (`typescript-js/lib/lib.*.d.ts`).
  - Without a loader, the commands say there is no language service on this host. A fragment installed from its archive while the runtime runs gets none: a host's entry can't reach it.
- `./node`: `nodeLibs`, the libraries read from the `typescript-js` package.
- Its texts are translated by the sidecar `org.statewalker.typescript.l10n` (de, fr, ru).

## Requires

- `@statewalker/system.files`: `FileContent`, `ProjectChanges` and `ProjectFiles`, plus `OpenResource`, `./code-editor` and `./language-server` in the client.
- `@statewalker/system.l10n`: `L10n`.
- `@statewalker/core.sdk` (`Access`, `Projects`, with `./a2ui` and `./client`), `@statewalker/core.sdk/access` (`AuthError`).
- `@statewalker/webrun-modules` (the npm registry's archives), `typescript-js` (`npm:typescript@6.0.3`), `@codemirror/view`.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import typescript from "@statewalker/fragment.typescript";
import { server as typescriptServer } from "@statewalker/fragment.typescript/server";
import { Diagnostics, Symbols } from "@statewalker/fragment.typescript/api";
import { useTypeScriptLibs } from "@statewalker/fragment.typescript/libs";
import { nodeLibs } from "@statewalker/fragment.typescript/node";
import files from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import { WriteFile } from "@statewalker/system.files/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

useTypeScriptLibs(nodeLibs); // once, in the host's entry
const app = await testApplication([
  l10n,
  workbench,
  withServer(files, filesServer),
  withServer(typescript, typescriptServer),
], { owner: "alice" });
const uri = "resource://notes/web/src/main.ts";
await app.run(WriteFile, { uri, text: "export function add(a: number, b: number) {\n  return a + b;\n}\nexport const n: string = add(1, 2);\n" });
await app.run(Symbols, { uri }); // { symbols: [{ name: "add", kind: "function", line: 1, … }, { name: "n", kind: "const", line: 4, … }] }
await app.run(Diagnostics, { uri }); // { diagnostics: [{ line: 4, code: 2322, message: "Type 'number' is not assignable to type 'string'.", … }] }
```

An application includes it by listing `org.statewalker.typescript` in its `Application.fragments`, and its host's entry gives the libraries: `useTypeScriptLibs(nodeLibs)` on Node, or `useTypeScriptLibs(fetchLibs(new URL("typescript/", location.href)))` in a tab whose build copies `typescript-js/lib/lib.*.d.ts` to `typescript/`. A TypeScript or JavaScript file then opens in its editor, and agents get the four reads as tools.

**Hosts.** TypeScript runs in the fragment's server part. It never runs on the page, which only draws the editor. The host's entry that calls `useTypeScriptLibs` is the one both halves run from. Per host:

- **Node:** the libraries come from the package (`./node`).
- **Browser host:** the runtime runs in the tab's worker, which fetches the libraries the build copied beside the page.
- **workerd and Cloudflare:** the Worker fetches the libraries from where the application serves them. `tests/workerd.test.ts` bundles the fragment's test application with TypeScript, minified: about 3.8 MB raw and 1.1 MB gzipped, within Cloudflare's limits (3 MB gzipped on the free plan, 10 MB paid). It then answers per caller under `workerd serve`. A service holds the project and the libraries in memory, tens of MB for a web project, against a Worker's 128 MB.

## Test

- `tests/service.test.ts`: the service on its own, covering symbols, diagnostics (types, syntax, a package without types against a missing file), completions, quick info, definitions (a project file and a library), changed and removed files, `tsconfig.json`, JSX, and a file it does not have.
- `tests/programs.test.ts`: what goes to the server part: the files once, then what changed, all again after a sleep; each caller's questions answered from their own files; many files in several calls.
- `tests/packages.test.ts`: types of packages, from a registry on the loopback (`tests/registry.ts`) and from the project's `node_modules`: versions, a package's own imports, `@types`, Node's modules, JSX, `npm:` and esm.sh imports, missing and too large packages, files without types, a version changed (also while one is loading), a package installed later, archives that unpack to too much or lie about their files, a package hidden from a member, the setting off, completions that do not wait, a registry that is not reached.
- `tests/commands.test.ts`: the commands on the fragment's test application (`tests/app.ts`). It covers:
  - the owner's answers, and an unsaved text answered but not written;
  - a write followed, and completions;
  - the project's folder, so a file outside it is not in it;
  - a member a file is hidden from, through an import. Its type, documentation, exports and file appear in no diagnostic, quick info, definition or completion. The owner gets them all, which shows the probes ask the right questions. A direct request for the file is refused exactly as a missing file is;
  - an agent's path rules, and completions not offered to an agent;
  - each method of the language server protocol, with Windows line ends too;
  - a stranger;
  - a host without libraries;
  - a `tsconfig.json` with a target and no `lib` (that target's libraries), and with a `lib`.
- `tests/editor.test.ts`: the editor on a test application (`core.host.node/testing`'s `testApplication`). A TypeScript file opens in it and saves; JavaScript and JSX open in it while JSON keeps the text editor; a member who may only read cannot save.
- `tests/client.test.ts` (jsdom): problems, definitions, references and a new name through a fake runtime; failures as nothing; the component's draft and Mod-S.
- `tests/workerd.test.ts`: the test application bundled as a Worker (Rolldown, minified), its gzipped size within Cloudflare's limit, and under `workerd serve` with the libraries fetched from the loopback. It covers symbols, diagnostics and definitions, a package's types, a member's hidden file, and an agent.
- `tests/contract.test.ts`: its id; every command is a read and `completions` is not an agent's; its client half ships in the package; its code is host-free, only `./node` reading Node's files; the runtime half does not import TypeScript. `tests/l10n.test.ts`: the sidecar's texts.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`system.files`](../system.files), [`system.l10n`](../system.l10n).
- Used by: [`org.statewalker.build-fragment`](../org.statewalker.build-fragment), [`org.statewalker.scripts`](../org.statewalker.scripts), [`apps/code-studio`](../../apps/code-studio), [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
