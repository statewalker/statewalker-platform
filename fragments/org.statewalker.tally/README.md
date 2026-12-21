# @statewalker/fragment.tally

A counter with a view: the count lives in the fragment's own instance and survives its sleep, and the Tally view shows it with +1 and Reset buttons. It is the smallest example of a fragment that keeps state.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.tally/<name>`)

| Command | Title | Access | Exposed to |
| --- | --- | --- | --- |
| `increment` | +1 | write |  |
| `reset` | Reset Tally | write |  |
| `count` | Tally | read |  |
| `show` | Tally | read |  |

**View types**

`org.statewalker.tally/tally`

**Menu items and keys**

- View: Tally (`show`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.tally/tally` | workspace | any |  |

**Halves**

- Server half (its fragment instance): `count`, `add`, `reset`.

**Requires**

`system.l10n/api` (adapter), `runtime/views` (adapter)
<!-- provides:end -->

- `increment`, `reset` and `count` each answer `{ count }`; `show` opens the Tally view. None is exposed to agents or MCP: the tally is a person's.
- The view object `tally` (one per runtime) shows the count with +1 and Reset; its buttons run `increment` and `reset`, and the view reloads after either command, from whatever caller.
- The server half keeps the count in the fragment's instance, so it survives the runtime's sleep.
- No client half: the Tally view's tab is its view type's (its title, translated as `views.tally`, and the `check` icon). The server part keeps the count and announces each change (`TallyChanged`), which reloads the view; the commands and the view reach it only through the `Tally` adapter.
- Texts: English inline.

## Requires

- `@statewalker/system.l10n` (`L10n`) for its texts, and the runtime's `Views` for its view.
- `@statewalker/core.kernel` (with `./a2ui`).

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import l10n from "@statewalker/system.l10n";
import tally from "@statewalker/fragment.tally";
import { CountTally, Increment, ResetTally } from "@statewalker/fragment.tally/api";

const app = await testApplication([l10n, tally]);
await app.run(Increment); // { count: 1 }
await app.run(Increment); // { count: 2 }
app.sleep();
await app.run(CountTally); // { count: 2 }
await app.run(ResetTally); // { count: 0 }
```

An application includes it by listing `org.statewalker.tally` in its `Application.fragments`, as the assistant application (`apps/assistant/application.ts`) does.

## Test

- `tests/contract.test.ts`: the fragment's id is its api's `ID`, its four commands are under it with their title, output and descriptions, its tokens are plain data, its menu item is as before, and its tab is its view type's.
- `tests/app.test.ts`, on its own test application (the fragment and `system.l10n`, Node): increment, the count across a sleep, and reset through its commands; the view's +1 is the `increment` command and the view follows a command run elsewhere; no tally command is an agent's tool.
- The tally also runs in `apps/assistant/tests/assistant.test.ts`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 7 of 8: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.kernel`](../../packages/core.kernel), [`system.l10n`](../system.l10n).
- Used by: [`apps/assistant`](../../apps/assistant).
<!-- layer:end -->
