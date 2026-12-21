# @statewalker/fragment.hello

A starting point for a new fragment: a Hello view that greets the name typed into it, a `greet` command that people, agents and MCP can run, a greeting setting, a server half that counts the greetings, and a greeting later as a job, the fragment's own Workflow. Copy this folder to start your own fragment.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.hello/<name>`)

| Command | Title | Access | Exposed to |
| --- | --- | --- | --- |
| `greet` | Greet | write | agent, mcp |
| `greetings` | Greetings | read | agent, mcp |
| `greet-later` | Greet later | write | agent, mcp |
| `greeting-job` | Greeting job | read | agent, mcp |
| `show` | Hello | read |  |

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

- Server half (its fragment instance): `greetings`, `greet`, `greetLater`, `greetingJob`.
- Client half (`client.ts`): no components of its own.
- Host bindings (its server half's context): `ctx.workflows`.

**Requires**

`system.l10n/api` (adapter), `runtime/views` (adapter)
<!-- provides:end -->

- `greet` (`{ name }`) answers `{ message, count }`: the greeting setting ("Hello" by default), the name trimmed, and the number of greetings so far. A name must be 1 to 100 characters: its token's schema says so (Valibot, plain JSON Schema at run time), and the kernel refuses any other before the command runs.
- `greetings` answers `{ count, last }`: the count and the last name greeted.
- `greet-later` (`{ name, seconds }`) answers `{ job }` at once: a job, the fragment's Workflow `greet-later` (in `src/server.ts`, statewalker/statewalker-root#879), waits `seconds` (1 to 3600) and then greets once, in a step, through the server half. A host that restarts while the job waits runs it on from its last completed step: the greeting is counted once. `greeting-job` (`{ job }`) answers its status (`queued`, `running`, `waiting`, `complete`…) and, once complete, its `{ message, count }`; an unknown job fails with its declared error `not-found` (`{ job }`). The Workflow is the server half's (`defineServer(methods, { workflows })`, in the short `workflow(fn)` form, its `server` typed), which the fragment's `bindings.workflows` are derived from; it is started as a job of the caller's through `ctx.jobs`, and a host without Workflows refuses it.
- `greet`, `greetings`, `greet-later` and `greeting-job` are agents' and MCP's tools; `show` (the Hello view) is not. A user with no rights in the runtime is refused.
- The view object `hello` (one per runtime): a name field, Greet, the greeting and the count. It reloads on the typed change `greetings-changed`, which the server half announces with each greeting, whoever greets (a command, an agent, the Workflow).
- The adapter `Greeter`, the only gateway of the commands and the view to the server half, a plain forward of its four methods (`forward(...)`): reached as `ctx.get(Greeter)`, it acts as the call's caller, from this fragment or another; a fragment not yet on the declaration API reaches it with `workspace.require(Greeter)`, as the runtime.
- The server half (`src/server.ts`, the package's `./server` entry, which the runtime half never imports) keeps the count and the last name in the fragment's instance, so they survive the runtime's sleep; its methods are checked against `GreeterApi` (`ServerOf<GreeterApi>`).
- `src/api.ts` builds every key from `ID` written once (`declare(ID)`, `@statewalker/core.kernel/schema`), its schemas the kernel's builders; `src/index.ts` declares its contributions as data, an array read without running anything; its version is its `package.json`'s.
- The client half names the Hello view's tab by the view's title, with the `info` icon (until the page reads both from the view type, statewalker/statewalker-root#1007).
- Texts: English inline, read through `L10n`.

## Requires

- `@statewalker/system.l10n` (`L10n`) for its texts, and the runtime's `Views` for its view.
- `@statewalker/core.kernel` (with `./a2ui`).
- To change the greeting setting, an application also needs `system.workbench`, whose `SetSetting` command writes settings.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { SetSetting } from "@statewalker/system.workbench/api";
import { withServer } from "@statewalker/core.kernel";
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

- `tests/contract.test.ts`: the fragment's id is its api's `ID`, its commands are under it, and `greet`, `greetings`, `greet-later` and `greeting-job` are exposed to agents and MCP; it declares its Workflow `greet-later`; every command has a title, an output and descriptions (`contractProblems`), and every token is plain data, byte for byte the tokens of the API before `declare(ID)` (`tests/fixtures/api-before.json`); the runtime half alone has no server part and no version, and its package pairs it with both.
- `tests/adapters.test.ts`: another fragment's `ctx.get(Greeter)` acts as its caller (the job it starts is theirs, and another member may not follow it), and a fragment not migrated reaches `Greeter` with `workspace.require`, as the runtime.
- `tests/app.test.ts`, on its own test application (`system.l10n`, `system.workbench` and the fragment, Node): `greet` follows the greeting setting, checks the name's length and counts; the count survives a sleep; the Hello view greets the name typed in it and shows the count, and reloads on a greeting run elsewhere; agents and MCP reach `greet` and `greetings` but not `show`; a stranger is refused; `greet-later` starts a job that waits, then greets once, its status followed to its greeting, a name or a wait out of range is refused, and an unknown job fails with `not-found`.
- `tests/client.test.ts`: the client half names the view's tab by its title, with its icon.
- In the template application, `apps/template/tests/hello.test.ts` and its scenario run it on every host, the job across a restart of the host while it waits.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 7 of 8: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.kernel`](../../packages/core.kernel), [`system.l10n`](../system.l10n).
- Used by: [`apps/template`](../../apps/template).
<!-- layer:end -->
