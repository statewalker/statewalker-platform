# @statewalker/core.a2ui

A2UI for the platform: the messages fragments build their surfaces with (text, rows, fields, buttons bound to view objects and commands), the shared view types such as the editor, and the contract of a fragment's client half. It renders nothing.

## Provides

- Messages: `text`, `row`, `column`, `divider`, `list`, `field`, `button`, `image`, `act`, and the types `Component`, `Binding`, `A2uiMessage`, `ActionMessage`.
- Shared views: `Editor` (the view every editing fragment provides), `editorRef`, `editorHead`, `watchesOwn`.
- The client half's contract: `ClientModule`, `ClientRenderer` (components, surfaces, page items), `ClientContext` and `InstanceContext` (what the page gives it: `run`, resources' bytes, and `narrow`: a `NarrowedLink` under the page's token narrowed by a Biscuit block, which a sandbox's broker runs its grant with), `ClientElement`, `SurfaceInfo`, `PageItem`, and `draftText` (a text bound to a view object's draft field).

## Requires

- `@statewalker/core.kernel` (tokens, view types).
- `@statewalker/webrun-views` (the declarative view reference).

## Use

```ts
import { button, column, text } from "@statewalker/core.a2ui";
import type { ClientRenderer } from "@statewalker/core.a2ui";
```

A fragment's `views.ts` returns components built with these messages; its client half exports `activate(renderer: ClientRenderer)` and defines its components there.

## Test

`tests/boundaries.test.ts`: `src` imports only its own modules and its declared dependencies. The messages are exercised through the fragments and `apps/platform-model/test`. `pnpm test`.
