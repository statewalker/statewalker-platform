# @statewalker/system.files

The files core fragment (id `system.files`): the storage behind resources (a `FilesApi` per project), every files command (create, rename, copy, move, delete, upload), and the text editor as its client half; its `./code-editor` entry is CodeMirror for the editing fragments' client halves.

## Provides

- Adapters (`system.files/api`): `ProjectFiles` (a project's `FilesApi`, each call travelling to the fragment's instance), `FileContent` (a resource's text and bytes; a write marks it changed), `FileSelection` (the point the explorer provides); it also provides the runtime's `Content` per resource. The view `Text` (`resource+text://…`).
- Commands, `system.files/<local>`: `read`, `write`, `stat`, `list`, `mime-type`, `views-of` (exposed to agents and MCP); `open`, `open-with`, `open-file`, `editors-for`, `configure-default-editor`; `upload`, `download`, `new-file`, `new-folder`, `rename`, `move`, `delete`, `duplicate`; `copy`, `cut`, `paste`, `copy-to`, `move-to`, `copy-path`; `mount`, `edit-mount`, `unmount`; `save`; `changes` (exposed to agents and MCP), `watch`. Without a `uri`, a command acts on the `FileSelection`; an answer a dialog would ask can be passed as an argument.
- The project change stream (`ProjectChanges`, `system.files/changes`): batches of resource URIs (`ChangeBatch`, origin `runtime` or `outside`). Writes inside the runtime feed it at once (one batch per microtask). Changes from outside arrive while a storage is open (`open(uri)`, or the command `system.files/watch`), from the host's watcher of its backend (`fs.watch` on Node, `FileSystemObserver` in a browser) through the instance's events, else from a scan by size and modification time every `system.files/scan-interval` ms (storages a page holds are scanned through the page). An outside change marks its resource changed; an echo of the runtime's own write is dropped. Each reader gets only the URIs its caller sees; `version(uri)` is the seq of the last batch under a folder.
- Projects (the kernel's `Projects` adapter and `Project` handles; ADR projects-natures-builders-and-history 2-7): a folder holding `.project/manifest.json` (`MANIFEST`, the kernel's `ProjectManifest`: name, natures, fragments, builders, output, settings) anywhere in the composite file system. Each mount is scanned when first asked, down to `system.files/project-depth` levels, never inside a project, never into dot folders or `node_modules`; the result is cached, published to the workspace (`Workspace.setProjects`: `project://<name>`, `Resource.project`), and dropped and scanned again when a change touches a `.project` folder or anything outside the projects found. The runtime configuration may declare projects (its `projects: [{ path, ... }]`, by their folders' URIs, `Workspace.declaredProjects()`): they exist without a manifest, and their fields win over it. A caller gets only the projects whose folders they see, and no manifest they may not read; nothing in a manifest is read as access. Commands `projects`, `project-of` (exposed to agents and MCP) and `open-as-project` ("Open as Project…" on the explorer's folders: writes the manifest, asking the name; refused inside a project or over one).
- Natures (`Nature`, `NatureSpec`, `ProjectListing`; ADR 9-10): fragments contribute them through the registry (`provide(Nature, { level: "workspace", create: () => ({ id, title, fragments, detect }) })`, the id its fragment's or `<fragment id>/<name>`); `detect` is synchronous over the project's files (three levels, 2000 paths), its result kept for the project's change version. The declaration and the manifest turn natures on (a list, or `true`) or off (`false`). The fragments a project's natures bring (an unknown nature's own fragment too) and its manifest's `fragments`, when the runtime lacks them, are its `missing`; the commands `projects` and `project-of` propose them to the owner (`RuntimeApi.proposeInstall`), never install them. The command `natures` lists the natures and, for a folder, those detected (what "Open as Project…" suggests).
- Project settings (ADR 7): a resource-level `Settings` provider gives every resource in a project its manifest's `settings` (a declaration's win over them) as the `project` scope, narrowest of all; it falls back to the mount's scopes, and sets there (the manifest is edited as a file). A mount's root handle keeps the mount's scopes. Delete reads `confirm-delete` for its first target.
- View types `system.files/text-editor` (the fallback `Editor`, drawn by `CodeEditor`) and `system.files/rendition-viewer` (a view URI, read-only).
- Settings groups `files` and `files.editors`; settings `system.files/confirm-delete`, `system.files/markdown-editor`, `system.files/associations`, `system.files/scan-interval`, `system.files/project-depth`.
- Client half `src/client.ts`: the `CodeEditor` DOM component on CodeMirror, bound to the view object's draft text; Mod-S runs `save`.
- `./code-editor`: `createCodeEditor`, `languageOf`, `EditorLanguage`, `CodeEditor` (CodeMirror 6 with a syntax mode per language, each loaded on first use, and a theme from the shadcn tokens).

## Requires

- `@statewalker/core.kernel` (`./a2ui`: surfaces; `./client`: `draftText`), `@statewalker/core.access` (path access).
- `@statewalker/system.l10n` (`L10n`) and `@statewalker/system.workbench` (`Workbench`, for its dialogs).
- `@statewalker/webrun-files`, `webrun-files-composite`, `webrun-files-rpc` (the projects' storage, served from its instance); `@codemirror/*` and `@lezer/highlight` for the editor.
- The tokens in its `requires`: `L10n`, `Settings`, `Views`, `Workbench`. The files backends come from the hosts (`node`, `opfs`, `local`) and from `system.s3`.

## Use

```ts
import { FileContent, WriteFile } from "@statewalker/system.files/api";

const text = await workspace.resource(uri).require(FileContent).text();
await run(WriteFile, { uri: "resource://notes/a.md", text: "# A" });
```

Other fragments reach files only through `ProjectFiles` and `FileContent`. An editing fragment's client half imports `@statewalker/system.files/code-editor`.

## Test

`tests/app.ts` is the fragment's test application: system.files and what it requires on the in-process Node host, driven through the runtime's commands. `tests/changes.test.ts`: a runtime write reported at once; an outside write to a `node` storage from `fs.watch`; a storage without a watcher scanned while open and not after; each caller's changes filtered by their path rules. `tests/projects.test.ts`: projects across mounts within the depth, never nested; the cache following runtime and outside writes; declared projects; what a member sees, and that a manifest grants nothing (through the edge); open as project. `tests/natures.test.ts`: natures detected by two test fragments' detectors and their fragment proposed, not installed; a detection kept for the change version; the manifest turning natures on and off, an unknown nature's fragment proposed; the natures offered for a folder. `tests/settings.test.ts`: the manifest's and a declaration's settings as the project scope over the workspace's, read again after the manifest changes; Delete without a dialog in a project that turns confirmation off. `tests/files.test.ts` (the fragment and its api, commands under the fragment, client half and assets in the package) and `tests/code-editor.test.ts` (languages; remote text applied, typing reported). The operations run in `apps/platform-model/test` (`editors.test.ts`, `mounts.test.ts`, `resource-views.test.ts`, `access.test.ts`). `pnpm test`.
