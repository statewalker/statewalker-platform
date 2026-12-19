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
- It joins every session while the fragment is installed and leaves when it is removed. The fake model lists it when asked for `plugins`; the model proxy sends its instructions to the provider as a system message.
- No commands: nothing for agents or people to run.

## Requires

- `@statewalker/fragment.assistant` (the `AgentPlugin` point) and `@statewalker/core.kernel`.
- At run time, the assistant and what it requires: `system.l10n`, `system.workbench` and `org.statewalker.model-proxy`.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import assistant from "@statewalker/fragment.assistant";
import { Send } from "@statewalker/fragment.assistant/api";
import modelProxy from "@statewalker/fragment.model-proxy";
import planner from "@statewalker/fragment.planner";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

const app = await testApplication([l10n, workbench, modelProxy, assistant, planner]);
const reply = await app.run(Send, { text: "plugins" });
reply.events.at(-1)?.text; // the fake model lists org.statewalker.planner, day-plan, organizer
await app.call("remove", "org.statewalker.planner"); // its plugin leaves the next step
```

An application includes it by listing `org.statewalker.planner` in its `Application.fragments`, as the assistant application (`apps/assistant/application.ts`) does.

## Test

- `tests/contract.test.ts`: the fragment contributes only its plugin.
- `tests/app.test.ts`, on its own test application with the assistant (`system.l10n`, `system.workbench`, `org.statewalker.model-proxy`, `org.statewalker.assistant` and the fragment, Node): its instructions, skill and agent join a session, leave when the fragment is removed and come back when it is installed again; it has no command of its own.
- A session lists it in `apps/assistant/tests/assistant.test.ts`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 7 of 8: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.kernel`](../../packages/core.kernel), [`org.statewalker.assistant`](../org.statewalker.assistant).
- Used by: [`apps/assistant`](../../apps/assistant).
<!-- layer:end -->
