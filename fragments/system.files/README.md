# @statewalker/system.files

The files core fragment (id `system.files`): the storage behind resources (a `FilesApi` per project), every files command (create, rename, copy, move, delete, upload), and the text editor as its client half; its `./code-editor` entry is CodeMirror for the editing fragments' client halves.

## Provides

- Adapters (`system.files/api`): `ProjectFiles` (a project's `FilesApi`, each call travelling to the fragment's instance), `FileContent` (a resource's text and bytes; a write marks it changed), `FileSelection` (the point the explorer provides); it also provides the runtime's `Content` per resource. The view `Text` (`resource+text://…`).
- Commands, `system.files/<local>`: `read`, `write`, `stat`, `list`, `mime-type`, `views-of` (exposed to agents and MCP); `open`, `open-with`, `open-file`, `editors-for`, `configure-default-editor`; `upload`, `download`, `new-file`, `new-folder`, `rename`, `move`, `delete`, `duplicate`; `copy`, `cut`, `paste`, `copy-to`, `move-to`, `copy-path`; `mount`, `edit-mount`, `unmount`; `save`. Without a `uri`, a command acts on the `FileSelection`; an answer a dialog would ask can be passed as an argument.
- View types `system.files/text-editor` (the fallback `Editor`, drawn by `CodeEditor`) and `system.files/rendition-viewer` (a view URI, read-only).
- Settings groups `files` and `files.editors`; settings `system.files/confirm-delete`, `system.files/markdown-editor`, `system.files/associations`.
- Client half `src/client.ts`: the `CodeEditor` DOM component on CodeMirror, bound to the view object's draft text; Mod-S runs `save`.
- `./code-editor`: `createCodeEditor`, `languageOf`, `EditorLanguage`, `CodeEditor` (CodeMirror 6 with a syntax mode per language, each loaded on first use, and a theme from the shadcn tokens).

## Requires

- `@statewalker/core.kernel`, `@statewalker/core.a2ui` (surfaces, `draftText`), `@statewalker/core.access` (path access).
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

`tests/files.test.ts` (the fragment and its api, commands under the fragment, client half and assets in the package) and `tests/code-editor.test.ts` (languages; remote text applied, typing reported). The operations run in `apps/platform-model/test` (`editors.test.ts`, `mounts.test.ts`, `resource-views.test.ts`, `access.test.ts`). `pnpm test`.
