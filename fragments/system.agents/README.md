# @statewalker/system.agents

Gives an application's members a real agent: statewalker-ai's agent harness (Flue's agent loop and pi-ai's model connectors) runs inside the application's own Worker, on the model the runtime's owner chose and with the key from the owner's vault. Each member has their own agent sessions, and their agent works on the runtime's files only as far as the path rules for agents let it. The assistant's Chat view sends to it.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`system.agents/<name>`)

| Command | Title | Access | Exposed to |
| --- | --- | --- | --- |
| `usage` | Get the Model Usage | admin |  |
| `show-usage` | Model Usage | admin |  |
| `status` | Agents Status | read |  |
| `missing` | What the Model Lacks | read |  |
| `set-key` | Set the Model's Key… | admin |  |
| `clear-key` | Forget the Model's Key | admin |  |

**View types**

`system.agents/usage`, `system.agents/model-key`

**Menu items and keys**

- the settings dialog: Model Usage (`show-usage`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `system.agents/agents` | workspace | any |  |
| `system.agents/model` | workspace | any |  |
| `system.agents/usage` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `system.agents/provider` | `""` | Provider (choice, group `system.agents/model`) |
| `system.agents/endpoint` | `""` | Endpoint (string, group `system.agents/model`) |
| `system.agents/model` | `""` | Model (string, group `system.agents/model`) |
| `system.agents/fast-model` | `""` | Fast model (string, group `system.agents/model`) |
| `system.agents/monthly-tokens` | `""` | Monthly limit (string, group `system.agents/model`) |

**Halves**

- Server part (its fragment instance): `available`, `harness`, `runtime`, `session`, `setSession`, `threadOf`, `step`, `refusal`, `begin`, `count`, `begun`, `used`.
- Host bindings (its server part's context): `ctx.objects`.

**Requires**

`runtime/settings` (adapter), `runtime/vault` (adapter), `runtime/views` (adapter)
<!-- provides:end -->

- **The harness's Durable Objects.** The fragment declares statewalker-ai's six classes (`bindings.objects`: `ISSUER`, `WORKSPACE`, `USER`, `PROFILES`, `AGENT`, `DATABASE`) by their module, `@statewalker/system.agents/objects`, which only the application's Worker imports. The devkit's build exports each under the fragment's class name, and the host binds it as `OBJECT__SYSTEM_AGENTS__<NAME>`. Each class is told that prefix, so it finds the others. Importing the module installs the embedding host in the Worker. On Cloudflare the classes live in the fragment's own Worker, beside its instances, each created by a migration of its own (`object:<class>`); the build puts the harness's WebAssembly beside the Worker as a module. In a page, the Worker gets Node's polyfills, with `process.browser` set so that TypeScript's `sys` still takes the tab for a browser.
- **The embedding host** (`src/host.ts`) gives the harness what a standalone deployment reads from its own configuration. It keeps nothing itself: each of its calls goes back to the app runtime, which answers it from the member's grant (the fragment's declared `answer`, reached by `ctx.ask` from the fragment's instance and by the runtime's `objectCall` from the objects), since a Durable Object may not do I/O on behalf of another one on workerd and Cloudflare. It gives:
  - one harness workspace per member of an app runtime, so a member's sessions are theirs alone;
  - short-lived tokens the runtime mints for a member's turn (never the member's own token);
  - the runtime's projects as first-level folders, each as the member's agent may reach it: a path hidden from agents is missing, and a path the member may only read refuses writes;
  - the member alone, in the role their level gives (admin: owner and the workspace's admin; write: editor; read: reader);
  - the owner's model as the harness's catalog, and the key as a deployment secret that may go only to the model gateway and the endpoint's host;
  - the turn's host (`AgentTurnHost`, given by the assistant): its tools (the commands exposed to agents), its commands of the agent's shell (`commands()`, which decide themselves whether they may run: the gate sees the `bash` call alone), its gate (the owner's policy), its run hooks before the first tool call, its instructions (the agent plugins'), and, with `files`, the file system its file tools and shell work on in place of the projects' own. With the mode `draft` (`DRAFT_MODE`) writing and deleting files is not asked about, since that file system keeps the changes apart until the member accepts them. A session gets the files of its own turn alone, and none while its turn is not known here (the runtime restarted); while the member's mode is `draft`, a turn that keeps no draft writes nothing.
- **`Agents`** (workspace adapter, declared with `adapter(Agents, …)`; its turns and scratch projects are the runtime's, shared by every caller's adapter): `status()`, `send(member, text, progress, host)`, `approvals(member)`, `answer(member, id, allow, progress, host)`, `stop(member)`, `history(member)`, `clear(user)`; `send`, `stop`, `history` and `clear` take a `thread` too, another of the member's sessions kept apart from their current one (a chat session's); `hasThread(user, thread)` says whether one has a harness session yet. `send` puts the member's grant in the registry, sets the mode `host.mode` names, starts their session if they have none, posts the message and follows the turn to its end, reading its items as they come: `progress` gets the events so far each time they grow. A turn that waits on an approval asks `host.approve`; answered, the turn goes on. Left unanswered (no page to ask), the approval waits in the harness, even while the runtime sleeps, until `answer` takes it. `stop` cancels the turn that runs in the session asked for (their own with no `thread`), found by the harness's own record of their session when this runtime does not follow it.
- **`Model`** (workspace adapter, reached with `ctx.get(Model)`, or `workspace.requireFor(Model, undefined)` for the runtime's own work): one-shot requests of the owner's model for a fragment that runs its own loop (the wiki's ask, fsm-process's agent states). `ready()` says whether the owner chose a model and set its key; `step({ messages, tools }, { caller, for, use, maxTokens })` sends one request through the harness's model gateway (statewalker-ai's `ModelGateway`) with the key bound to the gateway and the endpoint's host, and answers `{ text, toolCalls, cut }`, with the key cut out of them and of any error, even when the provider echoes it. `use: "fast"` sends it to the owner's fast model (the strong one where they chose none); `maxTokens` is how long the answer may be (4,096 tokens when absent, 32,000 at most), and `cut` says that it ended there; `for`, the asking fragment's id, is the name its tokens are recorded under. `askData(model, { name, messages, schema }, options)`, from the package's `/data`, asks for data: an object that fits the schema, or `Unanswered` thrown. There is no harness session and none of the harness's tools: the fragment's tools go to the model as definitions and the fragment runs what it calls. A tool's result reaches the model as the user's text (`Tool result: …`). The runtime half reads the owner's choice and key, and gives them to the fragment's own instance for that one request: the model clients live there, and the instance keeps neither. It works on every host, plain Node too.
- **What the model used** (`Usage`, `GetModelUsage`, `ShowModelUsage`): the fragment's instance records the tokens of every request, by UTC day, member, fragment that asked and model: those of `step` as they are answered, those of a chat's turn as it goes, also when the turn outlasts the ten minutes a call waits for it. The requests by which the harness shortens a long session's history count with the turn they come before. The "Model usage" view (menu View) shows a month of it: the total against the owner's limit, each day, and the sums by member, by use and by model. Only owners (admin) see it. Tokens are counted, not money, since prices are the provider's: `input` is all that was read, `cached` the part that came from the provider's cache, which costs less.
- **The monthly limit** (setting `monthly-tokens`: `2000000`, `500k` or `2M`; none when empty or 0) holds for everyone in the workspace together. Once the month's tokens reach it, a `step` is refused with the reason, a chat's new turn is `unavailable`, and a turn that runs is stopped with what it did kept, its last event saying why. Requests already on their way are counted when they end, so a month may go a little over the limit. The tokens are those the provider reports: of an endpoint that reports none, only the requests are counted, and the limit never comes. A text that is no number stops the requests too, rather than count as no limit. The month starts again on the first, UTC. A long job of another fragment (writing a site) stops with its error, keeps what is written, and goes on from there when it is started again.
- **`GetAgentsStatus`** answers whether the host runs the harness (`available`) and whether the owner has chosen a model (`configured`), with the reason when an agent cannot answer.
- **Chosen files.** A member whose token is held to some files (`withinFiles` of `@statewalker/core.sdk/access/tokens`; the assistant's `turn` with `within`) has an agent held to them for that turn: its file tools, its shell and every command it runs find no other file, and a project that holds none of them is not among its folders. The next turn of the same conversation may be held to others, or to none. Such a conversation has a harness workspace of its own, so a turn of another one, running at once, gives it no more files. One that is held to less than at its last turn starts anew in another workspace: the agent has not what it read, nor finds it in its past sessions or its memory. Its approvals are asked while its turn runs, and not listed by `approvals`.
- **Only reading.** A member whose token only reads (`onlyReading`; the assistant's `turn` with `plan`) has an agent that writes nothing for that turn. Its conversation gets a harness workspace of its own, as one held to chosen files does, and keeps it for its later turns: a turn of another conversation that runs meanwhile gives it nothing. What was said before is told to the agent in the first message there, the newest 20,000 characters; what the harness kept in its memory for the member is not.
- **`SetProviderKey`** and **`ClearProviderKey`** keep the provider's key in the owner's vault. Only the owner runs them (admin).
- **Settings** (group "Agents' model"): `provider` (`anthropic` or `openai`), `endpoint` (the provider's base URL), `model`, `fast-model` (a smaller one of the same provider, for many small requests; chats use `model`) and `monthly-tokens` (the limit above). They are read from the owner's own settings (the user scope) only, so an editor of the runtime never chooses where the owner's key goes.
- `GetAgentsStatus` answers `needs` too: `model` or `key`, what the owner has still to give. A row in Settings beside the model says whether the key is there, sets, replaces and forgets it; `SetKey` without a key asks the person for it.

## Requires

- The runtime's `Settings` and `Vault`; `@statewalker/system.files` (`ProjectFiles`) for the projects' files. Without a project, a member's session runs in a scratch project held in memory.
- `@statewalker/ai-host-do` (statewalker-ai's harness; it pins `@flue/runtime` 2.3.0 and `@earendil-works/pi-ai` ~1.4.0, and so does this package) and `@statewalker/core.sdk/access/tokens` (`asAgent`, to narrow the member's token for their agent).
- A host that runs the application's Worker and binds fragments' Durable Object classes: CellB on Node, on Bun and in a page, workerd, and Cloudflare. On plain Node, `GetAgentsStatus` says "unavailable" and the assistant falls back to its own model, as it does wherever the owner has chosen no model.
- The grants the runtime gives before a turn live in the app runtime's memory; after a restart they are empty until the member's next message.

## Use

```ts
// the owner chooses the model and keeps the key in her vault (a page holding it is connected)
await run(SetSetting, { key: "system.agents/provider", value: "openai", scope: "user" });
await run(SetSetting, { key: "system.agents/endpoint", value: "https://api.openai.com/v1", scope: "user" });
await run(SetSetting, { key: "system.agents/model", value: "gpt-5", scope: "user" });
await run(SetProviderKey, { key: "sk-…" });
await run(GetAgentsStatus); // { available: true, configured: true }

// a member's turn, from another fragment's command (the assistant's Send), its `ctx`
const { user, level } = ctx.runtime.principal({ caller: ctx.caller });
const events = await ctx
  .get(Agents)
  .send({ user, level, caller: ctx.caller }, "What does AGENTS.md say?", (so) => show(so));
```

```ts
// data from the model, in another fragment: many small requests on the fast model
const { topics } = await askData<{ topics: string[] }>(
  ctx.get(Model),
  {
    name: "topics",
    messages: [{ role: "user", text: `List the topics of this text:\n${text}` }],
    schema: s.object({ topics: s.array(s.string()) }),
  },
  { use: "fast", caller: user, for: ID },
);

// how many tokens this month took, of how many
const { tokens, limit } = await ctx.get(Usage).month();
```

An application includes it by listing `system.agents` in `Application.fragments`, with `system.files` for the projects' files. The assistant (`org.statewalker.assistant`) uses it when it is installed.

## Test

`tests/app/` is the fragment's test application: `system.l10n`, `system.workbench`, `system.files`, this fragment and the assistant, and the same with a probe fragment. The tests drive it through the edge as alice (the owner) and bob (an editor). Its model is statewalker-ai's scripted model, served by the test over HTTP as an OpenAI-compatible endpoint.

- `tests/agents.test.ts`, on CellB on Node:
  - an editor's settings don't choose the model, and nothing reaches the endpoint they name (a turn says no model is chosen until the owner chooses one);
  - the owner's settings and her vault's key do;
  - in the Chat view the turn shows while the model is held (the user's row, the view busy), then the answer comes and stays;
  - the model receives the owner's key and model, with the project's `AGENTS.md` in the instructions;
  - the agent reads a project file through its tools, but a file hidden from agents fails to read and its text never reaches the agent;
  - each member's sessions are their own;
  - what each member's turns used is recorded once; a turn that reaches the monthly limit is stopped with what it did kept, and no other starts;
  - a new session starts the history again.
- `tests/agents.test.ts`, on plain Node: the status says "unavailable", and so does a turn.
- `tests/contract.test.ts`: every command with its title, its output and descriptions; an empty or overlong key refused as `invalid-input` before the vault is reached.
- `tests/model.test.ts`, on plain Node with a probe fragment: `Model` is not ready, and says why, until the owner chooses a model and sets its key. A step then reaches the scripted model with her key and no harness tools, and answers its text (`SAY`) and its tool calls (`CALL`). A call and its result are sent as conversation text. A provider that echoes the key gives it back cut out, in its text and in a call's arguments. A provider's refusal is the step's error, and the key is never in it. The fast model takes the steps that ask for it, once the owner chose one. A step's length reaches the provider, and an answer cut off says so. `askData` gives data of its schema, or throws.
- `tests/usage.test.ts`, on plain Node: each request is recorded for its member, its fragment and its model, and stays through a sleep; at the limit the model is not asked, an editor's setting counts for nothing and a limit that is no number is refused; the view follows the requests, the limit and the months, for an owner alone; a turn read many times is counted once.
- `tests/l10n.test.ts`: the sidecar.
- `tests/tools.test.ts`, on CellB on Node and workerd, and on CellB on Bun in CI's `apps` matrix (`AGENTS_HOSTS` names the hosts), with the probe fragment (`tests/app/probe`: commands at each level, a run hook, an agent plugin, a view's context):
  - a read command runs as the member's agent, after the run hook, and the agent answers with its result; a turn without a tool call runs no hook;
  - the probe plugin's instructions reach the model (and not in the application without the probe);
  - an admin command is blocked by the default policy; a write asks in a dialog that only the turn's member sees, and runs once when allowed, not when denied;
  - get-context returns what the open Chat view describes; ask-user's question reaches the member and her answer continues the turn;
  - stop ends a running turn;
  - with no page to ask, a write's approval waits through two restarts of the runtime; another member cannot answer it, and the member's answer runs it once.
- `tests/tools.test.ts`, on CellB on Node: an agent's calls pass the runtime entry's checks (arguments against the command's input, URIs hidden from agents not found, an editor's agent runs no admin command even when the owner's policy allows it); an editor can only tighten the owner's policy; a failing run hook stops the turn's calls.
- `tests/tools.test.ts`, on CellB on Node and workerd: a turn held to a folder without its drafts reads, lists and writes nothing else, with the file tools, the shell or a command; the next turn of the session, held to nothing, does; two turns at once keep each its own files. Under Review two conversations at once write the same file to drafts of their own, which survive a restart, and the files change once they are accepted.

The assistant's and the code studio's applications run their agent turns on every host but plain Node, Cloudflare included (`apps/assistant/tests/agents.test.ts`, `apps/code-studio/tests/agents.test.ts`).

`pnpm test`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Core fragments**, layer 5 of 7: the fragments every application runs: files, explorer, workbench, languages, S3, peers.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`system.files`](../system.files), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.assistant`](../org.statewalker.assistant), [`org.statewalker.chat`](../org.statewalker.chat), [`org.statewalker.developer`](../org.statewalker.developer), [`org.statewalker.extractions`](../org.statewalker.extractions), [`org.statewalker.fsm-process`](../org.statewalker.fsm-process), [`org.statewalker.reports`](../org.statewalker.reports), [`org.statewalker.scripts`](../org.statewalker.scripts), [`org.statewalker.sites`](../org.statewalker.sites), [`org.statewalker.summaries`](../org.statewalker.summaries), [`org.statewalker.translate`](../org.statewalker.translate), [`org.statewalker.wiki`](../org.statewalker.wiki), [`apps/assistant`](../../apps/assistant), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/research`](../../apps/research).
<!-- layer:end -->

## Migration

No data moves. The assistant's old per-member histories stay in its instance, readable in the Chat view, until its next storage cleanup. A member's first message after the upgrade starts a new harness session. Rolling back is the previous release: system.agents' storage is its own and the assistant's is untouched.
