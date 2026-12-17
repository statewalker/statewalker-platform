# @statewalker/fragment.portable-text

The rich-text fragment (id `org.statewalker.portable-text`): a Markdown file edited as rich text on Portable Text, beside the Markdown editor. Its React client half is in `client/`, its views and contract in `src/`.

## Provides

- An `Editor` for `text/markdown`: the view type `org.statewalker.portable-text/editor`, a surface with a `RichTextEditor` (`text`, `uri`, `placeholder`; `text` is the Markdown, bound to the view object's draft field).
- Client half `client/client.tsx`: `RichTextEditor`, a WYSIWYG editor on `@portabletext/editor` with its toolbar, rendered with the page's React; Markdown in and out through `@portabletext/markdown`.
- No commands, settings or server half.

## Requires

- `@statewalker/system.files` (`FileContent`), `@statewalker/system.l10n` (`L10n`).
- `@statewalker/core.kernel`, `@statewalker/core.a2ui`, `@statewalker/ui.view.shadcn` and `lucide-react` (the toolbar), `@portabletext/editor`, `@portabletext/markdown`, `@portabletext/toolbar`.
- The tokens in its `requires`: `FileContent`, `L10n`.

## Use

An application lists it in its catalog; Open With then offers it for a Markdown file, and the `system.files/markdown-editor` setting can make it the default (`org.statewalker.portable-text/editor`).

## Test

`tests/contract.test.ts` (the fragment and its api, its client half in the package) and `tests/markdown.test.ts` (the Markdown round trip: seeded files, what the toolbar makes, an empty document). Choosing it as the editor runs in `apps/platform-model/test/editors.test.ts`. `pnpm test`.
