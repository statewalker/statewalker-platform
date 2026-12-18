# @statewalker/fragment.assistant

The fragment `org.statewalker.assistant`: agent sessions on a fake model, whose tools are only the commands fragments expose to agents, run under the user's Allow/Ask/Block policy with approvals as dialogs, and a Chat view (the assistant application, statewalker-root#847).

## Provides

- Commands, `org.statewalker.assistant/<local>`: `send` (`{ text }`: runs a turn, answers the events it added), `history`, `clear` (a new session), `show` (the Chat view), each on its caller's own session; none of these is exposed to agents: no agent drives a session. `ask-user` (`{ title, question, fields? }`: a dialog form, its `{ answers }` or `{ cancelled }`; asked in a member's turn, it is theirs alone to see and answer, `answeredBy`; "unavailable" with no page of theirs) is exposed to agents and MCP as a read.
- `turn` (`{ history, text }`: one turn of a session another fragment keeps, the chat fragment's; the events it adds, with this fragment's tools, policy, approvals, plugins and model provider; the calls run as the caller). Not exposed: no agent runs turns.
- `get-context` (an agent's read, also MCP): what the open views describe, `{ views: [{ view, description, content }] }`, from the `AgentContext` adapters fragments provide (todos does; the chat describes nothing).
- Agent plugins: the `AgentPlugin` adapters fragments provide (the planner) join every session; the fake model lists them on `plugins`; the model proxy gets their instructions as system messages.
- Agent runs (statewalker/statewalker-root#858): before a turn's first tool call, every `AgentRunHooks` adapter a fragment provides runs, in order, with the turn's text and user (the git fragment checkpoints there); one that throws stops the turn's calls. Each call runs under the caller's token narrowed for the agent (`asAgent(caller, AGENT)`, `AGENT` = `assistant`), so the path rules for agents and the fragments' defaults for agents hold for it, and it may not administer the runtime. A call made in the turn passes the runtime entry's checks as the agent (`withCaller`, statewalker-platform#345): the command's level and the token's own checks (an editor's agent runs no admin command, whatever the owner's policy allows), every URI the arguments name readable by the agent (a hidden one fails as a 404 would), and the reply without what the agent may not see.
- The fake model: `tools` lists its tools (the commands exposed to `agent`, with their access level); `call <command> [<json>]` calls one, its arguments checked against the command's schema; anything else gets the help.
- The policy: settings `org.statewalker.assistant/policy-read`, `policy-write`, `policy-admin` (`allow`, `ask`, `block`; by default allow, ask, block) in the group `org.statewalker.assistant/policy`: the owner's (their profile), which the runtime's own setting may only make stricter, since an editor writes it. Ask shows the workbench's dialog (Allow, Deny), which only the turn's user sees and answers (`answeredBy`, their own dialogs view); with no page of theirs to ask, the call is denied.
- A Chat view per member, `chatView(user)` (`assistant-chat-<user>`, with `params.user`, so the runtime's view hub serves it to that member alone, statewalker-platform#324; `chat` for the runtime's own work, with no caller), of the view type `org.statewalker.assistant/chat`: the member's session's events, a message field, Send.
- Menus: View › Chat, File › New Session.
- A server half (`server.ts`): each member's session, its last 200 events, which survive the runtime's sleep. No member reaches another's.
- A client half (`./client`, `src/client.ts`, statewalker-platform#342): names the Chat view's tabs (`chat` and each member's `assistant-chat-<user>`) in the platform's page by the view's title, with the `messages-square` icon.

## Requires

- `@statewalker/system.workbench` (`Workbench`: the approval dialog), `@statewalker/system.l10n` (`L10n`), the runtime's `Views`: the tokens in its `requires`.
- `@statewalker/core.kernel` (the registry's commands, `validate`, `withCaller`; `./a2ui`), `@statewalker/core.access` (`asAgent`).

## Use

The assistant application (`apps/assistant/application.ts`) includes it. A tool call runs as the user's agent (the user who sent the text, narrowed for the agent), limited to agent-exposed commands and the policy. Agents outside the runtime keep reaching it over MCP with their own attenuated tokens.

## Test

`tests/contract.test.ts`: the fragment and its api, no agent exposure. `tests/app.test.ts`, on its own test application (the fragment, system.l10n, system.workbench, the model proxy and a notebook fragment of the test, `@statewalker/core.host.node/testing`), through its commands: a session's tools are the agents' commands only; reads run, writes ask the member, who allows or denies; a blocked level never asks; the Chat view; ask-user; plugins; a turn another fragment keeps; get-context; each member's own session, view and approvals. `tests/agent-runs.test.ts`, on a test application in the Node host: the run's hooks before its first call (none for a turn without calls), a failing hook stops the calls, a call runs as the user's agent, a URI it may not see fails, no command above the user's level runs. `pnpm test`.
