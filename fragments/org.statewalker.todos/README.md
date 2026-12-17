# @statewalker/fragment.todos

The fragment `org.statewalker.todos`: the user's todo list, kept in its instance. A Todos view adds and clears; agents (and MCP) list and add, never clear (the assistant application, statewalker-root#847).

## Provides

- Commands, `org.statewalker.todos/<local>`: `list` (`{ items }`, an agent's read) and `add` (`{ text }`, 1 to 200 characters, an agent's write), both exposed to agents and MCP; `clear` (no exposure: the user's only); `show` (the Todos view).
- The view object `todos` (one per runtime), of the view type `org.statewalker.todos/todos`: a text field, Add, the list, Clear.
- The menu item View › Todos.
- An `AgentContext` (`@statewalker/fragment.assistant/api`): the Todos view tells an agent that asks its items.
- A server half (`server.ts`, one per app runtime): the list, which survives its sleep.
- Texts: English inline.

## Requires

- `@statewalker/system.l10n` (`L10n`) and the runtime's `Views`: the tokens in its `requires`.
- `@statewalker/core.kernel`, `@statewalker/core.a2ui`, `@statewalker/fragment.assistant/api` (the context point).

## Use

The assistant application (`apps/platform-model/apps/assistant.ts`) includes it; an agent calls `org_statewalker_todos__add`.

## Test

`tests/contract.test.ts`: the fragment and its api; which commands agents get. The todos run in `apps/platform-model/test/assistant.test.ts`. `pnpm test`.
