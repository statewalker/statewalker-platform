# @statewalker/fragment.hello

A starting point for a new fragment: a Hello view that greets the name typed into it, a `greet` command that people, agents and MCP can run, a greeting setting, a server part that counts the greetings, and a greeting later as a job, the fragment's own Workflow. Copy this folder to start your own fragment.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.hello/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `greet` | Greet | write | agent, mcp |  |
| `greetings` | Greetings | read | agent, mcp |  |
| `greet-later` | Greet later | write | agent, mcp |  |
| `greeting-job` | Greeting job | read | agent, mcp | `not-found` |
| `show` | Hello | read |  |  |

**View types**

`org.statewalker.hello/hello`

**Menu items and keys**

- View: Hello (`show`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.hello/greeter` | workspace | any |  |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `org.statewalker.hello/greeting` | `"Hello"` | Greeting (string, group `org.statewalker.hello/hello`) |

**Halves**

- Server part (its fragment instance): `greetings`, `greet`, `greetLater`, `greetingJob`.
- Host bindings (its server part's context): `ctx.workflows`.

**Requires**

`system.l10n/api` (adapter), `runtime/views` (adapter)
<!-- provides:end -->

- `greet` (`{ name }`) answers `{ message, count }`: the greeting setting ("Hello" by default), the name trimmed, and the number of greetings so far. A name must be 1 to 100 characters: its token's schema says so (core.sdk's `s.string`, plain JSON Schema), and core.sdk refuses any other before the command runs.
- `greetings` answers `{ count, last }`: the count and the last name greeted.
- `greet-later` (`{ name, seconds }`) answers `{ job }` at once. The job waits `seconds` (1 to 3600), then greets once. If the host restarts while it waits, it goes on from its last completed step, so the greeting is counted once. A host without Workflows refuses it.
- `greeting-job` (`{ job }`) answers the job's status (`queued`, `running`, `waiting`, `complete`…) and, once complete, its `{ message, count }`. An unknown job fails with its declared error `not-found` (`{ job }`).
- The view's *Greet later* shows the job under the form, to the member who asked: it runs `system.jobs`' command that opens a job with the view's slot `job` as its target.
- The job is the fragment's Workflow `greet-later`, declared in `src/server.ts` with `defineServer(methods, { workflows })` and the short `workflow(fn)` form. `ctx.jobs` starts it as the caller's.
- `greet`, `greetings`, `greet-later` and `greeting-job` are agents' and MCP's tools; `show` (the Hello view) is not. A user with no rights in the runtime is refused.
- The view object `hello` (one per runtime): a name field, Greet, the greeting and the count. It reloads on the typed change `greetings-changed`, which the server part announces with each greeting, whoever greets (a command, an agent, the Workflow).
- The adapter `Greeter`, the only gateway of the commands and the view to the server part, a plain forward of its four methods (`forward(...)`): reached as `ctx.get(Greeter)`, it acts as the call's caller, from this fragment or another; `workspace.require(Greeter)` refuses it.
- The server part (`src/server.ts`, the package's `./server` entry, which the runtime half never imports) keeps the count and the last name in the fragment's instance, so they survive the runtime's sleep; its methods are checked against `GreeterApi` (`ServerOf<GreeterApi>`).
- `src/api.ts` builds every key from `ID` written once (`declare(ID)`, `@statewalker/core.sdk/schema`), its schemas core.sdk's builders; `src/index.ts` declares its contributions as data, an array read without running anything; its version is its `package.json`'s.
- It has no client half: the Hello view's tab takes its title and its `info` icon from the view type.
- Texts: English inline, read through `L10n`.

## Requires

- `@statewalker/system.l10n` (`L10n`) for its texts, and the runtime's `Views` for its view.
- `@statewalker/core.sdk` (with `./a2ui`).
- To change the greeting setting, an application also needs `system.workbench`, whose `SetSetting` command writes settings.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { SetSetting } from "@statewalker/system.workbench/api";
import { withServer } from "@statewalker/core.sdk";
import runtimeHalf from "@statewalker/fragment.hello";
import { CountGreetings, Greet } from "@statewalker/fragment.hello/api";
import { server } from "@statewalker/fragment.hello/server";

// its two halves are built and loaded apart: pair them (a host's loader does the same)
const hello = withServer(runtimeHalf, server);
const app = await testApplication([l10n, workbench, hello], { owner: "alice" });
await app.run(Greet, { name: "Ada" }); // { message: "Hello, Ada!", count: 1 }
await app.run(SetSetting, { key: "org.statewalker.hello/greeting", value: "Hi" });
await app.run(Greet, { name: " Bob " }); // { message: "Hi, Bob!", count: 2 }
await app.run(CountGreetings); // { count: 2, last: "Bob" }
```

Its tests pair the halves by its package's entries and take its version from `package.json`: `await fragmentPackage(new URL("..", import.meta.url))` (`@statewalker/core.host.node/testing`). An application includes it by listing `org.statewalker.hello` in its `Application.fragments`, as the template application (`apps/template/application.ts`) does. To start a fragment, copy this folder to `fragments/<your id>`, rename the package (`@statewalker/fragment.<name>`) and `ID` in `src/api.ts`, and add it to an application.

## Test

- `tests/contract.test.ts`: the fragment's id is its api's `ID`, its commands are under it, and `greet`, `greetings`, `greet-later` and `greeting-job` are exposed to agents and MCP; it declares its Workflow `greet-later`; every command has a title, an output and descriptions (`contractProblems`), and every token is plain data (`tests/fixtures/api-before.json`); the runtime half alone has no server part and no version, and its package pairs it with both.
- `tests/adapters.test.ts`: another fragment's `ctx.get(Greeter)` acts as its caller (the job it starts is theirs, and another member may not follow it), and `workspace.require(Greeter)` is refused.
- `tests/app.test.ts`, on its own test application (`system.l10n`, `system.workbench` and the fragment, Node): `greet` follows the greeting setting, checks the name's length and counts; the count survives a sleep; the Hello view greets the name typed in it and shows the count, and reloads on a greeting run elsewhere; agents and MCP reach `greet` and `greetings` but not `show`; a stranger is refused; `greet-later` starts a job that waits, then greets once, its status followed to its greeting, a name or a wait out of range is refused, and an unknown job fails with `not-found`.
- `tests/calls.test.ts`: the fragment's commands called as functions (`commandsOf`), and a failure told by its code.
- `tests/stored-state.test.ts`: what the server part keeps, and what an older version stored, still read.
- `tests/views.test.ts`: the view's tab gets its title and icon with no client half, and the view reloads on a greeting from a command, an agent or the Workflow.
- In the template application, `apps/template/tests/hello.test.ts` and its scenario run it on every host, the job across a restart of the host while it waits.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`system.jobs`](../system.jobs), [`system.l10n`](../system.l10n).
- Used by: [`apps/template`](../../apps/template).
<!-- layer:end -->
