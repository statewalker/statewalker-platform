# @statewalker/fragment.planner

The fragment `org.statewalker.planner`: an agent plugin only, its instructions, a `day-plan` skill and an `organizer` agent, which join every assistant session while it is installed (the assistant application, statewalker-root#847).

## Provides

- An `AgentPlugin` (`@statewalker/fragment.assistant/api`) on the workspace: `planner`, its instructions, the skill `day-plan`, the agent `organizer`. The fake model lists it on `plugins`; the model proxy sends its instructions as a system message.
- No commands, views or settings.

## Requires

- `@statewalker/fragment.assistant` (the plugin point), `@statewalker/core.kernel`.

## Use

The assistant application (`apps/platform-model/apps/assistant.ts`) includes it. On the old line it was offered in the catalog and an agent could propose its install; that waits on lifecycle operations offered to fragments (statewalker-root#844).

## Test

`tests/contract.test.ts`: the fragment contributes only its plugin. `tests/app.test.ts`, on its own test application with the assistant: its instructions, skill and agent join a session and leave with the fragment; no command of its own. A session lists it in `apps/platform-model/test/assistant.test.ts`. `pnpm test`.
