# @statewalker/fragment.assistant

An agent session for each member of a runtime, with a Chat view: the agent's tools are only the commands fragments expose to agents, and each call runs as that member's agent under their Allow/Ask/Block policy, with approvals asked in a dialog. The same policy holds for MCP clients' tool calls, whose approvals and questions are asked in the client, as input requests. Without a model provider it answers with a small fake model, enough to list and call its tools.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.assistant/<name>`)

| Command | Title | Access | Exposed to |
| --- | --- | --- | --- |
| `send` | Send to the Assistant | write |  |
| `approvals` | Waiting Approvals | read |  |
| `answer-approval` | Answer an Approval | read |  |
| `stop` | Stop | read |  |
| `ask-user` | Ask the User | read | agent, mcp |
| `get-context` | What the Views Show | read | agent, mcp |
| `turn` | Run a Turn | write |  |
| `history` | Session | read |  |
| `clear` | New Session | write |  |
| `show` | Chat | read |  |

**View types**

`org.statewalker.assistant/chat`

**Menu items and keys**

- View: Chat (`show`)
- File: New Session (`clear`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.assistant/turn-streams` | workspace | any |  |
| `runtime/agent-gate` | workspace | any |  |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `org.statewalker.assistant/policy-read` | `"allow"` | Reads (choice, group `org.statewalker.assistant/policy`) |
| `org.statewalker.assistant/policy-write` | `"ask"` | Writes (choice, group `org.statewalker.assistant/policy`) |
| `org.statewalker.assistant/policy-admin` | `"block"` | Administration (choice, group `org.statewalker.assistant/policy`) |

**Halves**

- Server half (its fragment instance): `events`, `append`, `clear`.
- Client half (`client.ts`): no components of its own.

**Requires**

`system.l10n/api` (adapter), `runtime/views` (adapter), `system.workbench/api` (adapter)
<!-- provides:end -->

- `Send` (`{ text }`) runs a turn of the caller's own session and answers the events it added; `History` and `ClearSession` (a new session) act on it too, and `ShowChat` opens the caller's Chat view. None of these is exposed to agents: no agent drives a session.
- `RunTurn` (`{ history, text, thread? }`) runs one turn of a session another fragment keeps (the chat fragment's), with this fragment's tools, policy, approvals, plugins and model provider; the calls run as the caller. Where the agents run, the turn goes to the caller's harness session named `thread`, which keeps the history. Not exposed to agents.
- `AskUser` (`{ title, question, fields? }`): an agent's question as a dialog form, answering `{ answers }` or `{ cancelled }`. Asked in a member's turn it is theirs alone to see and answer (`answeredBy`); with no page of theirs it is "unavailable". Called by an MCP client that takes elicitations, it is asked there instead: an `elicitation/create` form, one text field per answer (statewalker/statewalker-root#921).
- `GetContext`: what the open views describe, `{ views: [{ view, description, content }] }`, from the `AgentContext` adapters fragments provide.
- Agent plugins: the `AgentPlugin` adapters fragments provide (the planner) join every session; the fake model lists them on `plugins`; the model proxy gets their instructions as system messages.
- Agent runs: before a turn's first tool call, every `AgentRunHooks` adapter runs, in order, with the turn's text and user (the git fragment checkpoints there); one that throws stops the turn's calls. Each call runs under the caller's token narrowed for the agent (`asAgent(caller, AGENT)`, `AGENT` = `assistant`) and passes the runtime entry's checks as the agent: the command's level and the token's own checks (an editor's agent runs no admin command, whatever the policy allows), every URI in the arguments readable by the agent (a hidden one fails as a 404 would), and the reply without what the agent may not see.
- The fake model: `tools` lists its tools (the commands exposed to `agent`, with their access level); `call <command> [<json>]` calls one, its arguments checked against the command's schema; anything else gets the help.
- The policy settings (by default reads allow, writes ask, administration block) are the owner's, from their profile; the runtime's own setting may only make them stricter, since an editor writes it. Ask shows the workbench's dialog (Allow, Deny) to the turn's user alone; with no page of theirs, the call is denied.
- The policy is the runtime's `AgentGate` too: every MCP tool call passes it before it runs (statewalker/statewalker-root#921). Block refuses the call; Ask asks the approval in the MCP client, as an input request, when the client takes elicitations (accept allows, decline or cancel denies), else in the dialog as for a turn.
- A Chat view per member, `chatView(user)` (`assistant-chat-<user>`, served to that member alone; `chat` for the runtime's own work): the session's events, a message field, Send. A turn streams into it while it runs: `busy`, and `current`, the turn's rows so far with the agent's text growing, written whole at most every 100 ms through the action's `flush()`; `events` is written once, when the turn ends (statewalker/statewalker-root#908).
- `TurnStreams` (adapter, workspace): a running turn's progress. A view action runs `Send` or `RunTurn` with `stream: <key>` (a random id, `streamKey()`) and listens to that key as its member; the turn publishes its events so far, to its own member's listeners only, each time they grow (the fake model then types its answer out a word at a time). `throttled(flush)` paces the view's writes (`STREAM_MS`, 100 ms). The key is plain JSON, so the commands keep every check, and another member's key takes a turn nowhere.
- The server half keeps each member's session, its last 200 events, across the runtime's sleep. No member reaches another's.
- The client half names the Chat view's tabs in the page by the view's title, with the `messages-square` icon.

## Requires

- `@statewalker/system.workbench` (`Workbench`: the approval and ask-user dialogs, when the caller does not answer in band), `@statewalker/system.l10n` (`L10n`), the runtime's `Views`.
- `@statewalker/system.agents` (`Agents`, statewalker/statewalker-root#940): when the application has it, Send runs the member's turn on statewalker-ai's harness, under the owner's model and key, and shows its items in the Chat view as they come; History reads the member's harness session and New Session starts another. Where the host runs no harness (plain Node), or the owner has not chosen the agents' model, the assistant answers as it does without `system.agents`. Old histories stay readable in the Chat view; nothing moves. The turn gets this fragment's tools, policy, hooks and plugins (statewalker/statewalker-root#941, `turnHost`): the commands exposed to agents are its tools (each by its id with `.` and `/` as `_`), run as the member's agent; the policy decides each call (a command by its level; a file tool runs only when reads are allowed, since it cannot wait on the member's approval, and a tool that may change files is refused when writes are blocked, else the harness asks about the change unless writes are allowed); the `AgentRunHooks` run before its first tool call; the `AgentPlugin` instructions join the agent's at every turn. An Ask shows the dialog to the turn's member; with no page of theirs the approval waits in the harness, even while the runtime sleeps: `Approvals` lists the caller's, `AnswerApproval` (`{ id, allow }`) answers one and the turn goes on. `StopTurn` stops the caller's running turn.
- `@statewalker/fragment.model-proxy` (`ModelProxy`): the model provider when the application has no `system.agents`, the host runs no harness or the owner has chosen no agents' model, and it is ready; otherwise the fake model answers (both retire with statewalker/statewalker-root#945).
- `@statewalker/core.kernel` (the registry's commands, `validate`, `withCaller`; `./a2ui`), `@statewalker/core.access` (`asAgent`).

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import assistant from "@statewalker/fragment.assistant";
import { Send } from "@statewalker/fragment.assistant/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

const app = await testApplication([l10n, workbench, assistant]);
await app.run(Send, { text: "tools" });
// { events: [{ role: "user", text: "tools" }, { role: "agent", text: "My tools: org.statewalker.assistant/ask-user (read), …" }] }
await app.run(Send, { text: "call org.statewalker.assistant/get-context" });
// …{ role: "agent", text: 'org.statewalker.assistant/get-context answered: {"views":[]}' }
```

An application includes it by listing `org.statewalker.assistant` in `Application.fragments` (as `apps/assistant`, `apps/chat` and `apps/code-studio` do). Agents outside the runtime keep reaching the same commands over MCP with their own attenuated tokens.

## Test

- `tests/contract.test.ts`: the fragment and its api; only `ask-user` and `get-context` exposed to agents.
- `tests/app.test.ts`, on its own test application (the fragment, `system.l10n`, `system.workbench`, the model proxy and a notebook fragment of the test), through its commands: a session's tools are the agents' commands only; reads run, writes ask the member, who allows or denies, and the session survives a sleep; a blocked level never asks and bad arguments are refused; the Chat view; ask-user; plugins and a turn another fragment keeps; get-context; each member's own session, view and approvals; the Chat view streams a turn (`busy` and the agent's text growing before the action ends, `events` written once). `tests/turn-streams.test.ts`: a turn's progress reaches only its own member's listeners.
- `tests/agent-runs.test.ts`, on a test application in the Node host: the run's hooks before its first call (none for a turn without calls); a failing hook stops the calls; a call runs as the user's agent; a URI it may not see fails as a 404; no command above the user's level runs.
- `tests/mcp.test.ts`, on the same test application over MCP 2026-07-28: on the wire, `ask-user` comes back `input_required` and the retry with the answer completes it; a write under Ask asks its approval first and runs only once accepted (declined, it is refused; an approval sent before it was asked counts for nothing; a blocked level is refused without asking); and with the official MCP client, whose elicitation handler answers both.
- `tests/client.test.ts`: the client half names the Chat view's tab, with an icon.

All on Node: `pnpm test`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 7 of 8: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.access`](../../packages/core.access), [`core.kernel`](../../packages/core.kernel), [`org.statewalker.model-proxy`](../org.statewalker.model-proxy), [`system.agents`](../system.agents), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.chat`](../org.statewalker.chat), [`org.statewalker.git`](../org.statewalker.git), [`org.statewalker.planner`](../org.statewalker.planner), [`org.statewalker.todos`](../org.statewalker.todos), [`org.statewalker.wiki`](../org.statewalker.wiki), [`apps/assistant`](../../apps/assistant), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio).
<!-- layer:end -->
