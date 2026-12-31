# @statewalker/fragment.javascript

Gives every JavaScript and TypeScript file four more views: its syntax tree, its JavaScript with the types removed, a minified version, and a Markdown summary of what it declares. They open like any resource and follow the file's writes; the fragment has no commands and no server part.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.javascript/ast` | resource | text/typescript, text/javascript, ..ts, ..mts, ..cts, ..js, ..mjs, ..cjs | `ast` |
| `org.statewalker.javascript/javascript` | resource | text/typescript, text/javascript, ..ts, ..mts, ..cts, ..js, ..mjs, ..cjs | `org.statewalker.javascript.javascript` |
| `org.statewalker.javascript/minified` | resource | text/typescript, text/javascript, ..ts, ..mts, ..cts, ..js, ..mjs, ..cjs | `org.statewalker.javascript.minified` |
| `org.statewalker.javascript/markdown` | resource | text/typescript, text/javascript, ..ts, ..mts, ..cts, ..js, ..mjs, ..cjs | `org.statewalker.javascript.markdown` |

**Requires**

`text` (view)
<!-- provides:end -->

For `.ts`, `.mts`, `.cts`, `.js`, `.mjs` and `.cjs` files, each view cached by core.sdk and made from the one before it (the file's text, then its syntax tree):

- `resource+ast://<project>/<path>` (`AstView`): the syntax tree as JSON (`application/vnd.lezer.tree+json`, Lezer's JavaScript grammar in its TypeScript dialect).
- `resource+org.statewalker.javascript.javascript://…` (`JavaScriptView`): the source with its types removed (`text/javascript`). Code the parser does not understand is refused, not printed.
- `resource+org.statewalker.javascript.minified://…` (`MinifiedView`): the JavaScript without comments and spaces.
- `resource+org.statewalker.javascript.markdown://…` (`MarkdownView`): the file's declarations (exported or not, with their doc comments), then its source (`text/markdown`).

A file of another kind has none of these views. system.files' `ViewsOf` lists them for a file.

## Requires

- `@statewalker/system.files` (the `Text` view each of its views starts from).
- `@statewalker/core.sdk`, and `@lezer/javascript` for the syntax tree.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import files from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import { WriteFile } from "@statewalker/system.files/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import javascript from "@statewalker/fragment.javascript";

const app = await testApplication([
  l10n,
  workbench,
  withServer(files, filesServer),
  javascript,
], { owner: "alice" });
const open = (uri: string) => app.host.api("runtime", app.runtime, "open", uri);
await app.run(WriteFile, { uri: "resource://notes/add.ts", text: "export const add = (a: number, b: number) => a + b;\n" });
await open("resource+org.statewalker.javascript.javascript://notes/add.ts");
// { mime: "text/javascript", body: "export const add = (a, b) => a + b;\n" }
```

An application includes it by listing `org.statewalker.javascript` in its `Application.fragments`, as the files application does.

## Test

- `tests/contract.test.ts`: the fragment's id is its api's `ID`.
- `tests/syntax.test.ts`: `minify` keeps a line a statement ends on and template literals whole; `stripTypes` removes optional and definite markers and type-only imports and exports, and refuses code the parser does not understand.
- `tests/app.test.ts`, on its own test application (`system.l10n`, `system.workbench`, `system.files` and the fragment, Node): a TypeScript file's syntax tree, JavaScript, minified version and summary as renditions; they follow the file's writes; a text file has no syntax tree.
- The views also run on a TypeScript file in `apps/files/tests/resource-views.test.ts`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`system.files`](../system.files).
- Used by: [`apps/files`](../../apps/files), [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
