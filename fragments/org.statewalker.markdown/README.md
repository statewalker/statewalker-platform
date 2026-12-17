# @statewalker/fragment.markdown

The Markdown fragment (id `org.statewalker.markdown`): views of Markdown resources (outline, preview), their commands, and the editor, CodeMirror beside a live preview, as its client half (`./client`).

## Provides

- Adapters (`@statewalker/fragment.markdown/api`): `Outline` (a note's headings, per `text/markdown` resource) and `RecentNotes` (the notes opened last, kept by the fragment's instance).
- The view `Html` (`resource+html://…`, the note as an article, themed by its setting) and an `Editor` for `text/markdown` (`.md`, `.markdown`) of the view type `org.statewalker.markdown/editor`, drawn by `MarkdownEditor`.
- Commands: `org.statewalker.markdown/outline`, `/recent` (exposed to agents; checked against the caller's access), `/save` (for agents and the JSON API).
- Settings groups `editor` and `editor.markdown`; the setting `org.statewalker.markdown/theme` (`plain` or `notes-light`).
- A server half (`server.ts`): the recent notes in the fragment's instance.
- Client half `./client` (`src/client.ts`): `MarkdownEditor` (the source in CodeMirror beside a live preview, Edit, Split or Preview, kept by the browser; links open files, images are read through the runtime), and `contributes(link)`, which provides `Outline` on the client's Workspace over `outline`.

## Requires

- `@statewalker/system.files` (`FileContent`, `OpenResource`, and `./code-editor` for the editor), `@statewalker/system.l10n` (`L10n`).
- `@statewalker/core.kernel`, `@statewalker/core.a2ui`, `marked` (the preview).
- The tokens in its `requires`: `FileContent`, `L10n`.

## Use

An application lists it in its catalog; a Markdown file then opens in its editor (or another, by the `system.files/markdown-editor` setting), and `resource+html://<project>/<path>.md` gives the article.

## Test

`tests/contract.test.ts`: the fragment and its api, commands under the fragment, the client half and assets in the package. Opening, saving and the HTML view run in `apps/platform-model/test` (`editors.test.ts`, `attach.test.ts`, `access.test.ts`, `runtime.test.ts`). `pnpm test`.
