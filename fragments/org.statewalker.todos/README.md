# @statewalker/fragment.todos

The user's todo list: a Todos view where they add items, finish them and clear the list, and commands that let agents and MCP list, add and finish todos but never clear them. The list lives in the fragment's own instance and is offered to the assistant as context.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.todos/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `list` | List Todos | read | agent, mcp |  |
| `add` | Add Todo | write | agent, mcp |  |
| `finish` | Finish Todo | write | agent, mcp | `no-such-todo` |
| `clear` | Clear Todos | write |  |  |
| `restore` | Restore Todos | write |  |  |
| `show` | Todos | read |  |  |

**View types**

`org.statewalker.todos/todos`

**Menu items and keys**

- View: Todos (`show`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.todos/todos` | workspace | any |  |
| `org.statewalker.assistant/context` | workspace | any |  |
| `system.workbench/findable` | workspace | any |  |
| `org.statewalker.assistant/questions` | workspace | any |  |

**Halves**

- Server part (its fragment instance): `list`, `add`, `finished`, `finish`, `clear`, `restore`.

**Requires**

`system.l10n/api` (adapter), `runtime/views` (adapter)
<!-- provides:end -->

- `list` answers `{ items }`, those still to do, oldest first, and `done`, the finished ones (the last 50), when there are any. `add` (`{ text }`) adds the text trimmed and answers the list; a blank todo or one over 200 characters is refused as `invalid-input`, saying why. `finish` (`{ text, done? }`) marks a todo as done, by its text, or with `done: false` puts a finished one back; a text the list does not have is refused as `no-such-todo`. All three are agents' and MCP's tools.
- `clear` empties both lists and is the user's only: it is not exposed, so no agent gets it. `show` opens the Todos view.
- The view object `todos` (one per runtime): a text field, Add, the list, a Done button on each todo (Not done on a finished one) and Clear. It follows an add from any caller.
- An `AgentContext` (`@statewalker/fragment.assistant/api`): when an agent asks, the Todos view tells it the todos ("The user's todo list").
- The server part (`src/server.ts`, the package's `./server` entry, which the runtime half never imports) keeps the list in the fragment's instance, so it survives the runtime's sleep, and trims each todo it adds; its methods are checked against `TodosApi` (`ServerOf<TodosApi>`).
- No client half: the Todos view's tab is its view type's (its title, translated as `views.todos`, and the `list` icon). The server part keeps the list and announces each change (`TodosChanged`), which reloads the view; the commands, the view and the agent context reach it only through the `Todos` adapter, a plain forward of its methods (`forward(...)`), acting as the caller.
- `src/api.ts` builds every key from `ID` written once (`declare(ID)`), its schemas core.sdk's builders (`s.*`); `src/index.ts` declares its contributions as data, an array; its version is its `package.json`'s.
- Texts: English inline.
- Removing a todo, and Clear, show a notification whose Undo brings them back. Clear is there only when there is something to clear.

## Requires

- `@statewalker/system.l10n` (`L10n`) and the runtime's `Views`.
- `@statewalker/core.sdk` (with `./a2ui`), and `@statewalker/fragment.assistant/api` for the context point (the assistant itself need not be installed).

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import l10n from "@statewalker/system.l10n";
import runtimeHalf from "@statewalker/fragment.todos";
import { AddTodo, ClearTodos, FinishTodo, ListTodos } from "@statewalker/fragment.todos/api";
import { server } from "@statewalker/fragment.todos/server";

// its two halves are built and loaded apart: pair them (a host's loader does the same)
const todos = withServer(runtimeHalf, server);
const app = await testApplication([l10n, todos]);
await app.run(AddTodo, { text: "milk" }); // { items: ["milk"] }
await app.run(AddTodo, { text: " bread " }); // { items: ["milk", "bread"] }
await app.run(ListTodos); // { items: ["milk", "bread"] }
await app.run(FinishTodo, { text: "milk" }); // { items: ["bread"], done: ["milk"] }
await app.run(ClearTodos); // { items: [] }
```

An application includes it by listing `org.statewalker.todos` in its `Application.fragments`, as the assistant application (`apps/assistant/application.ts`) does, its halves paired in `apps/assistant/catalog.ts`; an agent then calls the tool `org_statewalker_todos__add`. Its tests pair the halves by its package's entries and take its version from `package.json`: `await fragmentPackage(new URL("..", import.meta.url))` (`@statewalker/core.host.node/testing`).

## Test

- `tests/contract.test.ts`: the fragment's id is its api's `ID`; its commands are under it, and agents get `list`, `add` and `finish`, not `clear`; every command has a title, an output and descriptions, its tokens are plain data, its menu item is as before and its tab is its view type's; the runtime half alone has no server part and no version, and its package pairs it with both.
- `tests/app.test.ts`, on its own test application (`system.l10n` and the fragment, Node): todos are added trimmed, listed oldest first, kept across a sleep and cleared; a blank or too long todo is refused; a todo is finished and put back; agents list, add and finish, never clear; the Todos view adds the text typed, follows another caller's add, finishes and clears.
- The todos also run in `apps/assistant/tests/assistant.test.ts`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`org.statewalker.assistant`](../org.statewalker.assistant), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`apps/assistant`](../../apps/assistant), [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
