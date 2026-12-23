# @statewalker/fragment.planner

Teaches the assistant to plan the user's day: while it is installed, every assistant session gets its instructions, a `day-plan` skill and an `organizer` agent. It has no commands, views or settings of its own; it is the smallest example of an agent plugin.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.assistant/plugin` | workspace | any |  |
<!-- provides:end -->

- An `AgentPlugin` (the assistant's plugin point, `@statewalker/fragment.assistant/api`) on the workspace, named `planner`: the instructions "Plan the user's day from their todos: list them, then order them.", the skill `day-plan` and the agent `organizer`.
- It joins every session while the fragment is installed and leaves when it is removed. Its instructions join the agent's at every turn, on statewalker-ai's harness (`system.agents`).
- No commands: nothing for agents or people to run.
- No server part: its package has no `./server` entry. Its contribution is declared as data (an array), and its version is its `package.json`'s.

## Requires

- `@statewalker/fragment.assistant` (the `AgentPlugin` point) and `@statewalker/core.sdk`.
- At run time, the assistant and what it requires: `system.l10n`, `system.workbench` and `system.agents`.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import assistantRuntime from "@statewalker/fragment.assistant";
import { server as assistantServer } from "@statewalker/fragment.assistant/server";
import planner from "@statewalker/fragment.planner";
import agents from "@statewalker/system.agents";
import { server as agentsServer } from "@statewalker/system.agents/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

// the assistant's halves are built apart: pair them; the planner has no server part
const assistant = withServer(assistantRuntime, assistantServer);

const app = await testApplication([
  l10n,
  workbench,
  withServer(agents, agentsServer),
  assistant,
  planner,
]);
// every agent turn now has the planner's instructions, its day-plan skill and organizer agent
await app.call("remove", "org.statewalker.planner"); // its plugin leaves the next turn
```

An application includes it by listing `org.statewalker.planner` in its `Application.fragments`, as the assistant application (`apps/assistant/application.ts`) does; its catalog (`apps/assistant/catalog.ts`) gives it its package's version (`withServer(planner, undefined, { version })`).

## Test

- `tests/contract.test.ts`: the fragment contributes only its plugin, declared as data; it has no server part, and its package gives it its version.
- `tests/app.test.ts`, on its own test application with the assistant (`system.l10n`, `system.workbench`, `system.agents`, `org.statewalker.assistant`, the fragment and a probe that lists the assistant's plugins, Node): its instructions, skill and agent join, leave when the fragment is removed and come back when it is installed again; it has no command of its own.
- Its instructions reach the model in `apps/assistant/tests/agents.test.ts`, on CellB.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`org.statewalker.assistant`](../org.statewalker.assistant).
- Used by: [`apps/assistant`](../../apps/assistant).
<!-- layer:end -->
