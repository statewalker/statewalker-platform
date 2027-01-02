# @statewalker/fragment.assistant

An agent session for each member of a runtime, which the chat fragment (`org.statewalker.chat`) gives its views: the agent works only with the commands fragments expose to agents, and each call runs as that member's agent under their Allow/Review/Ask/Block policy, with approvals asked in a dialog. The turns run on statewalker-ai's harness through `system.agents`, under the model the runtime's owner chose; where no agents run (plain Node, or before the owner chose a model), a turn says why. The same policy holds for MCP clients' tool calls, whose approvals and questions are asked in the client, as input requests.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.assistant/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `send` | Send to the Assistant | write |  | `unavailable` |
| `approvals` | Waiting Approvals | read |  |  |
| `answer-approval` | Answer an Approval | read |  | `unavailable` |
| `stop` | Stop | read |  |  |
| `ask-user` | Ask the User | read | agent, mcp | `unavailable` |
| `connections` | Connections of a Conversation | read |  |  |
| `give-connections` | Give a Conversation Connections | write |  |  |
| `reads` | What the Agent Read | read |  |  |
| `ask-connection` | Ask for a Connection | read | agent | `no-conversation` |
| `choose-commands` | Choose Commands for a Task | read | agent | `unavailable` |
| `get-context` | What the Views Show | read | agent, mcp |  |
| `first-questions` | First Questions | read |  |  |
| `read-skill` | Read a Skill | read | agent, mcp | `no-skill` |
| `turn` | Run a Turn | write |  | `unavailable` |
| `undo-run` | Undo What a Turn Changed | write |  | `unknown-run`, `nothing-to-undo` |
| `undo-series` | Undo What an Agent Changed | write |  | `unknown-run`, `nothing-to-undo` |
| `show-run-change` | Show What a Turn Changed | read |  | `unknown-run` |
| `history` | Session | read |  |  |
| `clear` | New Session | write |  |  |
| `waiting-calls` | Changes Waiting for Review | read |  |  |
| `decide-calls` | Accept or Discard Waiting Changes | read |  |  |
| `show-waiting-file` | Show a Change That Waits | read |  | `no-comparison` |

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.assistant/transcripts` | workspace | any |  |
| `org.statewalker.assistant/waiting-calls` | workspace | any |  |
| `org.statewalker.assistant/drafts` | workspace | any |  |
| `org.statewalker.assistant/grants` | workspace | any |  |
| `org.statewalker.assistant/kept-reads` | workspace | any |  |
| `org.statewalker.assistant/restricted` | workspace | any |  |
| `org.statewalker.assistant/connections-of` | workspace | any |  |
| `org.statewalker.compare/version-source` | workspace | any |  |
| `org.statewalker.assistant/turn-streams` | workspace | any |  |
| `org.statewalker.assistant/suggested` | workspace | any |  |
| `org.statewalker.assistant/plugin` | workspace | any |  |
| `system.workbench/more-settings` | workspace | any |  |
| `runtime/agent-gate` | workspace | any |  |
| `org.statewalker.assistant/allowed-calls` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `org.statewalker.assistant/policy-read` | `"allow"` | Reads (choice, group `agent-policy`) |
| `org.statewalker.assistant/policy-write` | `"ask"` | Writes (choice, group `agent-policy`) |
| `org.statewalker.assistant/policy-admin` | `"block"` | Administration (choice, group `agent-policy`) |
| `org.statewalker.assistant/tools` | `"find"` | Commands given to the assistant (choice, group `agent-policy`) |
| `org.statewalker.assistant/restricted-folders` | `""` | Restricted folders (string, group `agent-policy`) |
| `org.statewalker.assistant/outside-tools` | `"find"` | Commands given to outside agents (choice, group `agent-policy`) |

**Halves**

- Server part (its fragment instance): `lately`, `entries`, `content`, `put`, `undraft`, `decide`, `told`, `dropDraft`, `events`, `append`, `drop`, `clear`, `keep`, `calls`, `take`, `settle`, `forget`, `noteReads`, `settleReads`, `reads`, `dropReads`, `keepReads`, `restrictedBy`, `restrict`, `given`, `give`, `dropCalls`.

**Requires**

`system.l10n/api` (adapter), `runtime/views` (adapter), `system.workbench/api` (adapter), `system.agents/agents` (adapter)
<!-- provides:end -->

- `Send` (`{ text }`) runs a turn of the caller's own harness session and answers the events it added, or fails `unavailable` with why no agents run here (`{ reason }`); `History` and `ClearSession` (a new session) act on it too, and `ShowChat` opens the caller's Chat view. None of these is exposed to agents: no agent drives a session.
- `RunTurn` (`{ text, thread?, stream?, within? }`) runs one turn of a session another fragment keeps (the chat fragment's), with this fragment's tools, policy, approvals and plugins; the calls run as the caller. The turn goes to the caller's harness session named `thread` (none: their current one), which keeps the history; where no agents run it fails `unavailable` with why. Not exposed to agents.
- `RunTurn`'s `within` holds the turn's agent to files and folders, `<project>/<path>` with masks and `!` to leave out, by narrowing its token (`withinFiles`): no tool of it reaches another, whatever it is told. It has no tools of outside services (`OUTSIDE`) either.
- `RunTurn`'s `plan` has the agent read and answer with a plan, its last event marked `plan`. The turn's token only reads (`onlyReading`), so nothing is written by a command, a file tool, the shell or an outside server's tool, whatever the settings allow or the agent is told. It is offered only the commands that read, and nobody is asked to approve anything. A run hook (undo) is not called: there is nothing to undo. Under Review it reads the draft of its conversation, and adds nothing to it.
- `AskUser` (`{ title, question, fields? }`): an agent's question as a dialog form, answering `{ answers }` or `{ cancelled }`. Asked in a member's turn it is theirs alone to see and answer (`answeredBy`); with no page of theirs it fails `unavailable`. Called by an MCP client that takes elicitations, it is asked there instead: an `elicitation/create` form, one text field per answer.
- The tools a turn starts with (`src/tools.ts`). With more than 20 commands exposed to agents, and `org.statewalker.search` in the application, the agent gets a few: `find-commands` (search), `ChooseCommands`, `run_command` (runs a found command by its id), `AskUser`, `GetContext`, and the commands agent plugins ask for (`AgentPlugin`'s `tools`). Its instructions tell it to decide first how to handle the message (answer at once, find a command, or have them chosen) and list the categories with their counts. `run_command` is no way around the policy: the call is decided, asked about, run and shown as a call of the command it names, and one with an unknown id or wrong arguments is refused before anyone is asked. With fewer commands, without the search, or with the setting `tools` at `all`, every command is a tool of its own.
- The commands exposed to agents are commands of the agent's shell too (its `bash` tool, `src/shell.ts`), so one line searches, reads what it finds and keeps the lines that matter: `search "late fees" --limit 5 | jq -r '.results[].uri' | doc-text | grep -i penalty`. A command's name is the end of its id (`system.files/move` is `files-move`, `org.statewalker.search/search` is `search`), and `run <id>` runs any of them. Its arguments are its required ones in order, `--option value`, or one JSON object (`-` reads it from the pipe); a file is a path (`/project/file`) or a resource URI; `--help` tells them. It answers JSON. `doc-text <file>...` writes Word, Excel, PowerPoint and PDF documents as Markdown. The policy decides each call: a blocked command is refused, and so is one that asks the member, since a line of the shell cannot wait for the answer (the agent calls it as a tool then). `AskUser` is not among them.
- `ChooseCommands` (`{ task }`): a helper apart from the session, one request of the owner's model, reads what each command does and answers those the task needs, in order, with why (`{ commands: [{ command, why? }] }`, at most 8). It runs none, reads only those the caller may ask for (at most 200; with more, the 50 nearest in the search), and a name it makes up is dropped (`src/choose.ts`). It fails `unavailable`, with why, without a model.
- Restricted data (`src/restricted.ts`): a connection marked `restricted`, or a folder that the setting `restricted-folders` names (the owner's folders and the workspace's together). Once a conversation has read from one, by a command, the agent's file tools or its shell, every call of it that may send something out of the application asks the person first and says why, also where the policy allows it or the person allowed the command in that conversation before; Review and Block stay as they are. Such calls are those of outside services and of commands tagged `*.share` or `agents.sends-out`. One check keeps a folder closed: until the conversation is marked for it, the token that the agent's commands run with reaches all files but those of it (`hold`), so lists, searches and whatever a command finds by itself leave it out. A call that names the folder, something in it, or what holds it, opens it and makes the mark, as the agent's own tools do when they open a file there; the agent is told which folders are closed, and that it opens one by naming it. A call that leaves out its project is refused until it names it. Reading on in the connection that all of the restricted data came from does not ask. The mark is kept with the conversation (`Restricted`) and goes only with it; the answer is not given when the mark can't be kept. Its limits: data copied from a restricted folder into another file, a table or an index is no longer known as restricted where its source is not named, nor is what a script kept or answered before, or what an application's page shows, the language model is sent what the agent reads, the agents of outside MCP clients belong to no conversation, so nothing is closed or marked for them, and code that the agent writes may send what it read when it runs without a call of the agent's: a page in a preview that is open already, a script at its next scheduled time. What the application does by itself when a file changes (a site that is written again, whose contents name its sources) reads as the application too. A turn that goes on from an approval answered alone goes on in its conversation; where that is not known any more, all that goes outside asks, and nothing restricted is read.
- Outside services (`src/outside.ts`): a conversation begins with none. What reaches one (a connection of `org.statewalker.mcp-servers`, an MCP server without connections) is told by the `connections(user)` of an `AgentCommands` adapter, and its commands have the tag `outside.<id>`. `GiveConnections` (`give-connections`, `{ thread?, ids, give }`) gives some to a conversation of the caller's or takes them back, and `ListConnections` (`connections`) tells which it has; no agent has either command. The agent is told which there are and asks for one with `AskConnection` (`ask-connection`, `{ connection, why }`): the person reads why and answers in a dialog, and the agent goes on in the same turn. The turn's token names what was given (`withConnections`), so a command, or a job it starts, uses no other. A change holds from the agent's next call on; a job that runs already keeps what it began with. The agents of outside MCP clients belong to no conversation: for them the policy decides alone.
- What the agent read is kept with the conversation (`src/ledger.ts`), over restarts: the files it opened with its own tools and the shell, those that its reading commands were given (not each file that a search found a passage in), and what outside services answered, with the titles and pages of what the answer held (the issues of a list) where it is JSON. A turn's last event says how much (`used`), and `ListReads` (`reads`, `{ thread?, turn? }`) tells it, for one turn or for the whole conversation. At most 5000 are kept of a conversation, the newest. No agent has this command.
- An approval names the command by its title and its id, with its values as text or the changes it would make, in the interface language. In a chat it also offers "Allow in this conversation": the same command is not asked about again there. That is kept in memory, for that member and that conversation, and is not offered for a command that always asks first (`ASK_FIRST`) nor for the shell. What the policy blocks stays blocked.
- Review: under the policy's fourth choice (for writes, administration, or one command; not for reads) a command's call does not run and nobody is asked. It is kept for the member (`WaitingCalls`, at most 100), the agent is told that it waits and that nothing ran, and goes on in the same turn. `ListWaiting` (`waiting-calls`, `{ thread? }`) tells the caller's calls with what they would do, and `DecideCalls` (`decide-calls`, `{ ids, accept }`) runs or discards them. The accepted run in the order they were made, after the `AgentRunHooks`, as the member's agent held to the files its turn was held to, under the policy and rights of that moment. One that fails stays in the list with why, and those after it are not run; so does one that would change something else than what was shown, with what it would change now. The agent is told what became of its calls at its next turn in that conversation. No agent reads or decides them. The shell refuses such a command (the agent calls it as a tool), and an MCP client is asked as under Ask.
- Files under Review: while writes are under Review, what the agent writes, moves or removes with its own file tools and in the shell goes to a draft of the conversation (`Drafts`, `src/drafts.ts`), over the files as they are. The agent reads its draft back and goes on; nobody else sees it, a command included. A draft holds at most 1000 files and 20 MB, 5 MB a file. `ListWaiting` tells its `files` (`new`, `changed`, `deleted`), `ShowWaitingFile` (`show-waiting-file`, `{ thread, uri }`) opens one beside the file as it is now (it fails `no-comparison` in an application without `org.statewalker.compare`), and `DecideCalls` takes `files: { thread, uris }` too. The accepted ones are written as the member's agent, held to the files its turn was held to, under the policy and rights of that moment, after the `AgentRunHooks`, so the git fragment can undo them (`changes`). A file someone changed after the agent did is not written over: nothing runs and `since` names it, until it is asked again with `over`. One the agent changed after it was shown (`shown`, the latest `at` of the list) is not written either: it stays, to be looked at again. No agent reads a draft by the comparison. The agent is told at its next turn what became of them.
- `GetContext`: what the open views describe, `{ views: [{ view, description, content }] }`, from the `AgentContext` adapters fragments provide.
- `FirstQuestions` answers `{ questions }`: up to four messages a new session can start with, from the `Questions` adapters fragments provide (the wiki's documents, the todos), one of each in turn. They are asked as the caller, so they never name a file hidden from them. An empty chat offers them as buttons (the chat fragment's).
- Commands added while the application runs: a fragment whose commands may not be there yet when a runtime has just woken (the tools of outside MCP servers) provides `AgentCommands`; a turn waits for its `ready()` before the agent is told its tools. A command of one member's own (`Command.only`) is a tool in that member's turns only. One tagged `outside` or `outside.<name>` (`OUTSIDE`) answers with text from outside the application, and is left out of the shell.
- Agent plugins: the `AgentPlugin` adapters fragments provide (the planner) join every session: their instructions join the agent's at every turn. One is this fragment's own, `search`: with `org.statewalker.search` in the application, it gives every session that fragment's guide on how to find something in the files, and its commands as tools from the first request (it is here since the search fragment can't name this one's tokens).
- Agent runs: before a turn's first tool call, every `AgentRunHooks` adapter runs, in order, with the turn's text, user and token (the git fragment checkpoints there); one that throws stops the turn's calls. What it answers is called once the turn ended, and tells the files the turn changed: they are the `changes` of the turn's last event (`{ by, mark, count, files }`, the first 50 files). `UndoRun` (`undo-run`, `{ by, mark, over?, leave? }`) has the fragment that told them put them back, and answers `undone`, the changes that undo the undo; with a file changed since that is in neither list it does nothing and names it in `since`. `ShowRunChange` (`show-run-change`, `{ by, mark, uri }`) opens one file before and after the turn. No agent runs either. Each call runs under the caller's token narrowed for the agent (`asAgent(caller, AGENT)`, `AGENT` = `assistant`) and passes the runtime entry's checks as the agent: the command's level and the token's own checks (an editor's agent runs no admin command, whatever the policy allows), every URI in the arguments readable by the agent (a hidden one fails as a 404 would), and the reply without what the agent may not see.
- An outside agent (an MCP client) gets a short tool list (`toolList`, `src/session.ts`): reading, listing, writing and editing files, what the agent plugins ask for, `find-commands`, and the host's `run_command` for all the others; its `instructions` name the categories to search in. The client chooses with `?tools=all` or `?tools=find` in the address, else the person's setting `outside-tools` does. With at most 20 commands, or without the search, it gets them all.
- An outside agent (an MCP client) has no turn: its writing calls are a series until it makes none for a minute (`src/series.ts`), one series for each person, agent and client name. The `AgentRunHooks` run before the first of them, with `outside` (what the client calls itself, and the name its token was narrowed to). Once the series is over, its person gets a notification, "Files changed by Claude Code: 3 (…)", whose Undo runs `UndoSeries` (`undo-series`, `{ by, mark }`) and puts them back in one step; the notification after it undoes the undo. A file that the person or somebody else may have changed too is asked about first. An agent with a token of its own (`asAgent`) is told from its person; one that holds the person's own token is not, so each of its files is asked about. A series is kept in memory: when the runtime stops before the minute is over, nobody is told, and the checkpoint before the series is still in the Git view. Where nothing could be kept first, the calls go on.
- The policy settings (by default reads allow, writes ask, administration block) are the owner's, from their profile; the runtime's own setting may only make them stricter, since an editor writes it. A choice for one command (`policy-command-<fragment>:<command>`) wins over its level, by the same rule: the owner's, and the runtime's only to tighten it. The settings dialog shows one for each command exposed to agents, in a group per fragment under Agent policy; a command nobody chose for follows its level, and one with the tag `ASK_FIRST` (what goes on by itself afterwards, a schedule say) asks even where writes are allowed. Ask shows the workbench's dialog (Allow, Deny) to the caller alone; with no page of theirs, an MCP call is refused (`nobody-to-ask`), and a turn's approval waits in the harness (below). A command that opens something to agents only for a call let through takes it from the `AllowedCalls` adapter (a commit, in `org.statewalker.git`): once, for those arguments, within a minute.
- The policy is the runtime's `AgentGate` too: every MCP tool call passes it before it runs. Block refuses the call; Ask asks the approval in the MCP client, as an input request, when the client takes elicitations (accept allows, decline or cancel denies), else in the dialog as for a turn. The refusal's code tells the agent why: `blocked`, `denied` by the person, or `nobody-to-ask` (no page is open and the client takes no questions: nothing ran).
- **Skills** (`src/skills.ts`): what an agent reads before some kind of work, and only then. At every turn it is told a line on each, its name and when to use it, and it reads the text with `read-skill`. A fragment gives them as data with its `AgentPlugin` (`skills: [{ name, description, text }]`): the notebooks', the scripts' and the sites' guides are such skills. A project keeps its own in files, `.agents/skills/<name>/SKILL.md` (the `description` of its properties is the line, and the files beside it are named with the text). An agent is told of those of the project its member works in, at most 40, and only what it may read; it reads one of another project by its URI.
- The gate gives an MCP client its `instructions` (`server/discover`): how addresses, projects and approvals work, the skills, then the agent plugins' instructions.
- When a person stops a turn, the harness ends it, and a call that still runs goes on to its end, unless its fragment ends it (`CallStop` of `system.workbench`, as `use-page` of `org.statewalker.preview` does).
- An approval shows what the call would change where a fragment says so for its command (`CallPreview` of `system.workbench`, as `edit-document` of `system.files` does), read as the agent; a call that would fail is refused with the reason, and nobody is asked. It runs only while it would change what was shown: when the file changed before the answer, or the runtime restarted, the call is refused and the agent makes it again.
- A session's events hold each tool's call and answer as data (`tool`: the command, its title and arguments), beside the text. `stepsOf(events)` puts each answer with its call, and `answerOf(step)` is what the command answered (`src/api.ts`).
- `TurnStreams` (adapter, workspace): a running turn's progress. A view action runs `Send` or `RunTurn` with `stream: <key>` (a random id, `streamKey()`) and listens to that key as its member; the turn publishes its events so far, to its own member's listeners only, each time they grow. `throttled(flush)` paces the view's writes (`STREAM_MS`, 100 ms). The key is plain JSON, so the commands keep every check, and another member's key takes a turn nowhere.
- The server part (`src/server.ts`, the package's `./server` entry, which the runtime half never imports) keeps what was said in each member's own session (`Send`), its last 200 events, across the runtime's sleep, until the chat fragment takes it over as one of the member's chats (`drop`); the session itself is the harness's. No member reaches another's. Its methods are checked against `TranscriptsApi` (`ServerOf<TranscriptsApi>`), and the `Transcripts` adapter forwards to them (`forward(...)`).
- `src/api.ts` builds every key from `ID` written once (`declare(ID)`, `@statewalker/core.sdk/schema`), its schemas core.sdk's builders; `src/index.ts` declares its contributions as data, an array, and its policy settings inline; its version is its `package.json`'s.
- No view and no client half: people talk to it in the chat fragment's views. The server part announces each change of a transcript (`TranscriptChanged`); the commands reach it only through the `Transcripts` adapter. An `AgentContext`'s `describe(ctx)` is read as the get-context call's caller.

## Requires

- `@statewalker/system.workbench` (`Workbench`: the approval and ask-user dialogs, when the caller does not answer in band), `@statewalker/system.l10n` (`L10n`), the runtime's `Views`.
- `@statewalker/fragment.search` (`./api`: `FindCommands`), where the application has it.
- `@statewalker/system.agents` (`Agents`): Send runs the member's turn on statewalker-ai's harness, under the owner's model and key, and gives its items as they come; History reads the member's harness session and `ClearSession` starts another. Where the host runs no harness (plain Node), or the owner has not chosen the agents' model, a turn fails `unavailable` with the agents' reason. The turn gets this fragment's tools, policy, hooks and plugins (`turnHost`): the commands exposed to agents are its tools (each by its id with `.` and `/` as `_`) or are found and run by `run_command`, and run as the member's agent; the policy decides each call (a command by its level; a file tool runs only when reads are allowed, since it cannot wait on the member's approval, and a tool that may change files is refused when writes are blocked, else the harness asks about the change unless writes are allowed); the `AgentRunHooks` run before its first tool call; the `AgentPlugin` instructions join the agent's at every turn. An Ask shows the dialog to the turn's member; with no page of theirs the approval waits in the harness, even while the runtime sleeps: `Approvals` lists the caller's, `AnswerApproval` (`{ id, allow }`) answers one and the turn goes on. `StopTurn` stops the caller's running turn: their own session's, or with `thread` that harness session's.
- `@statewalker/core.sdk` (the registry's commands, `validate`, `withCaller`; `./a2ui`), `@statewalker/core.sdk/access/tokens` (`asAgent`, `withConnections`).

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import runtimeHalf from "@statewalker/fragment.assistant";
import { GetContext, Send } from "@statewalker/fragment.assistant/api";
import { server } from "@statewalker/fragment.assistant/server";
import agents from "@statewalker/system.agents";
import { server as agentsServer } from "@statewalker/system.agents/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

// its two halves are built and loaded apart: pair them (a host's loader does the same)
const assistant = withServer(runtimeHalf, server);
const app = await testApplication([l10n, workbench, withServer(agents, agentsServer), assistant]);
await app.run(GetContext); // { views: [] }: no open view describes itself
await app.run(Send, { text: "hello" });
// on plain Node: throws "unavailable: this host does not run agents"; on CellB, workerd or
// Cloudflare, once the owner chose a model: { events: [{ role: "user", … }, { role: "agent", … }] }
```

Its tests pair its halves by its package's entries and take its version from `package.json`: `await fragmentPackage(new URL("..", import.meta.url))` (`@statewalker/core.host.node/testing`). An application includes it by listing `org.statewalker.assistant` in `Application.fragments` (as `apps/assistant`, `apps/chat` and `apps/code-studio` do), and its catalog pairs the halves with `withServer(runtime, server, { version })`. Agents outside the runtime keep reaching the same commands over MCP with their own attenuated tokens.

## Test

- `tests/mcp.test.ts` also holds the policy per command: the owner's choice wins over the level, the runtime's only tightens it. `tests/app.test.ts` reads those choices in the settings dialog.
- `tests/contract.test.ts`: the fragment and its api; only `ask-user`, `choose-commands`, `get-context` and `read-skill` exposed to agents; its tokens byte for byte those of the API before `declare(ID)` (`tests/fixtures/api-before.json`); the runtime half alone has no server part and no version, and its package pairs it with both; its settings are the policy's defaults the gate falls back to.
- `tests/app.test.ts`, on its own test application on plain Node (the fragment, `system.l10n`, `system.workbench`, `system.agents` and a notebook fragment of the test), through its commands: a turn says why no agents run; the first questions; ask-user; get-context; a skill read by its name, and the properties of a `SKILL.md`. A project's own skills are tested in `fragments/org.statewalker.developer/tests/assistant.test.ts`. `tests/turn-streams.test.ts`: a turn's progress reaches only its own member's listeners.
- `tests/tools.test.ts`: the tools a turn starts with, the helper's request and answer, a `run_command` call shown as its command. The whole way, on CellB and workerd: `apps/code-studio/tests/agents.test.ts`.
- Turns on the harness, on CellB with statewalker-ai's scripted model, are in `fragments/system.agents/tests/`: the tools, the policy (an editor only tightens it), approvals per member, ask-user, get-context, plugins, the run hooks (a failing one stops the calls), and each call as the member's agent through the runtime entry's checks.
- `tests/mcp.test.ts`, on the same test application over MCP 2026-07-28: on the wire, `ask-user` comes back `input_required` and the retry with the answer completes it; a write under Ask asks its approval first and runs only once accepted (declined, it is refused; an approval sent before it was asked counts for nothing; a blocked level is refused without asking); and with the official MCP client, whose elicitation handler answers both.

All on Node: `pnpm test`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`org.statewalker.compare`](../org.statewalker.compare), [`org.statewalker.search`](../org.statewalker.search), [`system.agents`](../system.agents), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.build-notebooks`](../org.statewalker.build-notebooks), [`org.statewalker.chat`](../org.statewalker.chat), [`org.statewalker.deploy`](../org.statewalker.deploy), [`org.statewalker.developer`](../org.statewalker.developer), [`org.statewalker.extractions`](../org.statewalker.extractions), [`org.statewalker.folder-sync`](../org.statewalker.folder-sync), [`org.statewalker.git`](../org.statewalker.git), [`org.statewalker.mcp-servers`](../org.statewalker.mcp-servers), [`org.statewalker.planner`](../org.statewalker.planner), [`org.statewalker.scripts`](../org.statewalker.scripts), [`org.statewalker.sites`](../org.statewalker.sites), [`org.statewalker.sql-tables`](../org.statewalker.sql-tables), [`org.statewalker.summaries`](../org.statewalker.summaries), [`org.statewalker.todos`](../org.statewalker.todos), [`org.statewalker.wiki`](../org.statewalker.wiki), [`apps/assistant`](../../apps/assistant), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/research`](../../apps/research).
<!-- layer:end -->
