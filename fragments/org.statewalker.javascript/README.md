# @statewalker/fragment.javascript

The JavaScript fragment (id `org.statewalker.javascript`): JavaScript and TypeScript sources as views: the syntax tree (@lezer/javascript), the source without types, and a minified version.

## Provides

For `text/typescript` and `text/javascript` resources (`.ts`, `.mts`, `.cts`, `.js`, `.mjs`, `.cjs`), cached views:

- `AstView` (`resource+ast://…`): the syntax tree as JSON (Lezer's JavaScript grammar, TypeScript dialect).
- `JavaScriptView` (`resource+org.statewalker.javascript.javascript://…`): the source with its types removed.
- `MinifiedView` (`resource+org.statewalker.javascript.minified://…`): the JavaScript without comments and spaces.
- `MarkdownView` (`resource+org.statewalker.javascript.markdown://…`): what the file declares and exports, then its source.

No commands, settings, server half or client half.

## Requires

- `@statewalker/system.files` (the `Text` view each of its views starts from), `@statewalker/core.kernel`, `@lezer/javascript`.
- The token in its `requires`: `Text`.

## Use

An application lists it in its catalog; then `resource+ast://notes/geo.ts` (or any of the views above) opens like any resource, and `system.files/views-of` lists them for a file.

## Test

`tests/contract.test.ts` (the fragment and its api) and `tests/syntax.test.ts` (`minify`, `stripTypes`). The views run on a TypeScript file in `apps/platform-model/test/resource-views.test.ts`. `pnpm test`.
