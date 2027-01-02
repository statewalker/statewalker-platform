# @statewalker/fragment.chat

Many chat sessions with an agent for each member of a runtime, with a Sessions view to keep them and a view per session to talk in. Each turn runs through the assistant, so a chat's tools, policy, approvals and model are the assistant's.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.chat/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `new` | New Chat | write |  | `no-collection`, `too-many` |
| `ask-new` | Ask in a New Chat | write |  |  |
| `rest-on` | Choose the Documents of the Chat | write |  | `not-found`, `no-collection`, `too-many` |
| `mode` | Plan or Build in the Chat | write |  | `not-found` |
| `point-at` | Ask About These Elements | read |  | `too-many-elements` |
| `let-go` | Remove Chosen Elements | read |  |  |
| `start` | New Chat | read |  |  |
| `last` | Last Chat | read |  |  |
| `list` | Chats | read |  |  |
| `find` | Find in Chats | read |  |  |
| `send` | Send to the Chat | write |  | `not-found`, `empty`, `no-collection`, `too-many`, `unavailable` |
| `stop` | Stop the Chat | write |  | `not-found` |
| `find-files` | Find a File to Name | read |  |  |
| `name-files` | Name Files in a Message | read |  |  |
| `history` | Chat History | read |  | `not-found` |
| `keep-answer` | Save the Answer as a Page | write |  | `not-found`, `no-answer`, `not-for-all`, `no-project` |
| `undo-turn` | Undo What an Answer Changed | write |  | `not-found`, `no-changes` |
| `review-changes` | Accept or Discard What Waits in a Chat | read |  | `not-found` |
| `rename` | Rename Chat | write |  | `not-found`, `no-title` |
| `delete` | Delete Chat | write |  | `not-found` |
| `restore` | Bring a Deleted Chat Back | write |  | `not-found` |
| `open` | Open Chat | read |  | `not-found` |
| `page` | Ask About This Page | read |  | `no-page` |
| `ask-about` | Ask About This File | read |  | `not-a-file` |
| `show-answer` | Show a Tool's Answer | read |  |  |
| `reviews` | Changes to Review | read |  |  |
| `sessions` | Chats | read |  |  |

**View types**

`org.statewalker.chat/sessions`, `org.statewalker.chat/reviews`, `org.statewalker.chat/session`

**Menu items and keys**

- File: New Chat (`new`, key `Ctrl+Alt+C`)
- `system.workbench/start`: New Chat (`start`)
- `system.explorer/context`: Ask About This File (`ask-about`)
- View: Changes to Review (`reviews`); Chats (`sessions`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.chat/chats` | workspace | any |  |
| `org.statewalker.assistant/plugin` | workspace | any |  |
| `org.statewalker.assistant/plugin` | workspace | any |  |
| `org.statewalker.assistant/plugin` | workspace | any |  |
| `system.workbench/findable` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `org.statewalker.chat/under-pages` | `false` | Ask about a page under it (boolean, group `chat`) |

**Halves**

- Server part (its fragment instance): `list`, `search`, `create`, `get`, `find`, `rename`, `rest`, `mode`, `remove`, `restore`, `alarm`, `events`, `adopt`, `append`, `turned`.
- Client half (`../client/client.tsx`): the components `ChatSession`, `ChatSessions`, `ChatReviews`.

**Requires**

`system.l10n/api` (adapter), `runtime/views` (adapter), `org.statewalker.assistant/turn` (command), `org.statewalker.assistant/stop` (command)
<!-- provides:end -->

- `NewSession` (`{ title? }`) creates a session and opens its view; an untitled one is named by its first message's first line (at most 60 characters). `ListSessions` answers the sessions, the last changed first; `FindSessions` (`{ query }`) answers those whose title or messages hold a text, case and accents ignored, each with the newest passage that does (a tool call's arguments are not searched); `StopSession` (`{ id }`) stops the turn a session runs, and only that one: what was said so far stays; `FindFiles` (`{ query }`) answers the files and folders whose name holds a text, those the caller's agent may read, as the paths its file tools take (`/<project>/<path>`; at most 5000 entries of a project are looked at, the best 8 answered); `SendMessage` (`{ id, text }`) runs a turn and answers the events it added; `SessionHistory`, `RenameSession`, `DeleteSession` (which closes its view and offers Undo) and `OpenSession` act on one session; `LastChat` opens the chat last used, a new one when there is none; `ShowSessions` opens the Sessions view. None is exposed to agents: no agent drives a chat.
- Each turn runs through the assistant's `RunTurn`: its tools are the commands fragments expose to agents, its calls follow the user's Allow/Review/Ask/Block policy with approvals in the workbench's dialogs, and it uses the assistant's agent plugins; it runs on statewalker-ai's agents (`system.agents`) under the model the owner chose. Where no agents run (plain Node, or before the owner chose a model), `SendMessage` fails `unavailable` with why (the assistant's code, which it declares) and the session's view shows it. A command on a session that is not the caller's fails `not-found`; an empty message `empty`; an empty title `no-title`.
- What the session's agent wants to change under Review waits in a list above the message field: its commands (`waiting`), each with what it would do, and the files of its draft (`waitingFiles`), each new, changed or deleted, which open beside the file as it is now. They are accepted or discarded alone or all together (`ReviewChanges`, `{ id, ids, uris, accept, over? }`, which runs the assistant's `DecideCalls`). A file changed by someone since is asked about first. One that failed says why and stays. Where the application has git, the accepted files are a row of the chat with their Undo. Deleting the chat discards what waits.
- What waits in all of the member's chats is in one view (`ShowReviews`, **View › Changes to Review**): by chat, commands and files, accepted or discarded there one at a time or all together, and under them the last ones decided (at most 50, kept by the assistant). A badge on each chat of the Chats view counts what waits in it; changes of a conversation that belongs to no chat are listed apart.
- Each session is a harness session of its member: `SendMessage` gives `RunTurn` the session's thread (`org.statewalker.chat/<id>`), the harness keeps the conversation and compacts it as it grows, and only the new message is sent. `DeleteSession` keeps the session, with its thread, for a day, and its notice offers Undo (`RestoreSession`); what waited there for the member's review is dropped. Then the server part's alarm lets go of it; its harness session stays in the harness. Nothing is migrated: a session's turns from before it had a thread (on the retired fake model or model proxy) stay readable in its view, and its next turn starts its thread without them.
- What a member said to the assistant itself (its `Send`, and its simple view of earlier versions) is one of their chats, marked `own`: it is taken over when their chats are read, goes on in the member's own session of the harness, so the agent remembers it, and is named after its first message.
- Sessions are each member's own: a command works on its caller's sessions, so another member of the runtime neither lists, reads nor changes them. The view objects are per member: `sessionsView(user)` (`chat-list-<user>`) and `sessionView(user, id)` (`chat-session-<user>-<id>`), each loading as the member it was opened for.
- The views' tabs are their view types' ("Chats" and "Chat", a session's tab its title); the client half places the Sessions view in the aside column. The server part announces each change of a member's sessions (`ChatsChanged`), which reloads both views; the commands and views reach the sessions only through the `Chats` adapter.
- The client half: `ChatSession` draws the session's messages and tool calls (a collapsible badge with the arguments) and a composer (Enter sends, Shift+Enter starts a new line). While a turn runs, Stop ends it and what is sent waits in the page, removable, until the turn ends; a message whose turn failed, or that the runtime did not take, stays under the conversation (`unsent`; `lost` in the page) with Retry and Remove, and holds the waiting ones back. None of these is stored: closing the chat's tab, a reload of the page (for those only the page holds) or the runtime's sleep drops them. Typing `@` lists files by name (`FindFiles`); picking one writes its path into the message, quoted when it holds a space. Files and folders dragged from the explorer into the message are named the same way (`NameFiles`). Nothing is attached: the agent reads the path with its own tools. Under each whole answer, "Save as note" keeps it as a quick note where `org.statewalker.notes` runs; `ChatSessions` draws the list by day (Today, Yesterday, Previous 7 days, Earlier), with a search in what was said, New, Rename and Delete (Delete confirmed in an alert dialog). Both are drawn with `core.ui.view-shadcn`, inside `webrun-views-react`'s tree.
- A tool's call is one folded line: the command's title and what it was asked. Unfolded, it shows what the command answered, drawn by that command's result view (`resultView`: the search's hits, a wiki's answer with its sources) or as a plain table, in a slot of the session's view (`ShowAnswer`, `{ view, call }`). The answer is the one the agent got; the command does not run again. A call that failed shows why. Folding it closes the view. Calls stored before their data was kept show their text.
- An empty session offers the assistant's `FirstQuestions` as buttons; one that is clicked is sent as if typed. They are asked when the session is opened, as its member.
- On a collection, those first questions are the ones its summary has (`org.statewalker.summaries`, where the application has it and an owner turned it on): asked again when another collection is chosen.
- An answer's links open their files beside the chat, at the section after the `#`: `[Offers](resource://notes/offers.pdf#page-3)`. Agents are told to name their sources so (`org.statewalker.search`).
- **Save as a page**, under the answer of a turn that ended, runs `keep-answer` (`{ id, event }`): a Markdown page in the folder `answers` of the project the chat rests on, titled by the question. Its properties say that an agent wrote it. The same answer is kept once, and a page someone changed is never written over. It fails `not-for-all` when someone who could read the page may not read what the answer was made from: the collection's documents, the files that the agent opened with its own tools and the shell since its conversation began (each turn's last event keeps them, `read`), or those that its calls and answers name.
- Under an answer whose turn changed files stands how many, with **Undo** (`undo-turn`, `{ id, mark, over?, leave? }`): it puts back these files and no others. The line unfolds to the files, each opening its change side by side (`org.statewalker.compare`). A file changed since is named, and the person chooses to put it back as well or to leave it. Undone, the line offers to make the changes again. What scripts stored, commits, deployments and what was sent outside are not undone, and the line says so. The files are kept by whichever fragment tells the assistant what a run changed (`org.statewalker.git`, by its checkpoints): without one, or with its checkpoints off, there is no line. A turn that failed shows none; its files are in the project's checkpoints.
- **Build** and **Plan**, beside the field, choose what the next messages are for (`mode`, `{ id, mode }`), and the session keeps it. In Plan the agent reads and answers with a plan, and its rights let it change nothing (`RunTurn`'s `plan`). `SendMessage` takes a `mode` for one message alone, so one that waits for its turn stays what it was sent as. Under the last answer, if it is a plan, stand **Build this**, which has it carried out, and **Edit the plan**: a changed plan is sent as the next message.
- **Asked from elsewhere.** `AskNew` (`ask-new`, `{ text, mode? }`) opens a new chat and sends its first message. It answers once the turn runs; the chat shows the rest, and keeps a message that got no answer.
- **Elements chosen in a preview.** `PointAt` (`point-at`, `{ elements }`) puts elements of a page into the message box of the caller's chat that is open, or of a new one when none is, and answers which. Each shows as a chip, which its `×` takes out (`let-go`). A message has at most ten. When it is sent they go with it, after the words, as data in a block of their own (`src/chosen.ts`): what the element is, what it says, and the files and lines it is written in. The page's text can't end that block. In the conversation the elements stand under the message, and each opens its file at its line.
- A turn streams into its session's view while it runs: `busy`, and `current`, the turn's events so far with the agent's text growing, written whole at most every 100 ms through the action's `flush()` from the assistant's `TurnStreams` (`SendMessage` takes the `stream` key it passes on to `RunTurn`); `events` is written once, when the turn ends. `ChatSession` draws `current` after the events. Its Stop button runs the command `StopSession` (`{ id }`), which ends that session's turn alone (the assistant's `StopTurn` with the session's thread) and keeps what the turn added so far; it is no action of the view, whose actions run one at a time and would wait for `send`.
- A chat may rest on a collection of documents (`org.statewalker.collections`, where the application has it): `NewSession` takes a `collection` (its file's URI), and `RestOn` (`{ id, collection?, without? }`) chooses it later, leaves out some of its documents (`<project>/<path>`), or goes back to every document. Over the composer the session's view says which, and lists the collections and the documents of the chosen one, each to check or uncheck. It holds from the next message on. The collection is read again at each turn, as the member, and the turn is given its files (`RunTurn`'s `within`): the agent's search, file tools, shell and commands find no other document, by its rights and not by an instruction. The files a message can name (`FindFiles` with the session's `id`) are held to it too. No collection's file is among them, so the agent can't choose what its next turn is held to. Where a project is taken without some of its documents, its output folder (what builds write, made of all of it) and its settings (`.project`) are left out too, unless the collection names the whole output folder, or files of it without the rest of the project; and the project's builds, tests, checks, preview, scripts and Worker do not answer the agent. A chat on all of a project keeps them, but for the scripts, which may write in it. When a chat is held to less than before (it read freely, or another collection), it starts anew for the agent: what it read before is not carried over, though it stays in the view. When the collection is gone, or can no longer be read, `SendMessage` fails `no-collection` and nothing is sent; 200 paths or more, those left out included, fail `too-many`.
- Outside services: where the application has any, a line over the composer names those the chat may use, none at first. It unfolds to the list, each to check or uncheck (the assistant's `give-connections`), also while a turn runs. A chat that rests on a collection has none.
- Once a chat has read restricted data (a restricted connection, or a folder that the assistant's settings name), a line over the composer says so, and that whatever it would send outside asks first.
- Under an answer whose agent read something stands **What it read**, with how much. It unfolds to the files, each opened by a click, and to what outside services answered, with a link to each issue or page where the service gives one; then to those of the whole chat. It is kept as long as the chat is.
- `PageChat` (`page`, `{ about? }`) opens the caller's own conversation about a file, to show in its page: a `view` block of a Markdown text names it (without `about`, the file is the page it stands in), and the setting `under-pages` (off) shows one under every file, in the slot `BELOW_FILE` of its editor. The view is there before the session is: its first message makes one (`about` in `ListSessions`), listed like the others; deleting it starts the conversation over. The agent is told which file the page is and reads it with its own tools, as the member. A member who only reads the workspace sees the box but can't send. A page that is renamed gets another conversation; the old one stays in the list. `AskAbout` (`ask-about`, `{ uri }`), in the explorer's menu of a file, opens the same conversation in a tab.
- The server part (`src/server.ts`, the package's `./server` entry, which the runtime half never imports) keeps each member's sessions and each one's last 500 events across the runtime's sleep; its methods are checked against `ChatsApi` (`ServerOf<ChatsApi>`), and the `Chats` adapter forwards to them (`forward(...)`).
- `src/api.ts` builds every key from `ID` written once (`declare(ID)`, `@statewalker/core.sdk/schema`), its schemas core.sdk's builders; `src/index.ts` declares its contributions as data, an array; its version is its `package.json`'s.
- Its texts in other languages are in the sidecar `org.statewalker.chat.l10n`.

## Requires

- `@statewalker/fragment.assistant` (`RunTurn`, `StopTurn`, `UndoRun`), `@statewalker/system.l10n` (`L10n`), the runtime's `Views`. The assistant in turn needs `system.agents` and `system.workbench`. `@statewalker/system.files` (`ProjectFiles`) when the application has it: without it no file can be named. `@statewalker/fragment.collections` (its commands) when the application has it: without it a chat rests on every document.
- `@statewalker/core.sdk`; for the client half `@statewalker/core.shell.browser` (`useModel`, `runOn`), `@statewalker/core.ui.view-shadcn`, `@statewalker/webrun-views-react`.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import assistantRuntime from "@statewalker/fragment.assistant";
import { server as assistantServer } from "@statewalker/fragment.assistant/server";
import chatRuntime from "@statewalker/fragment.chat";
import { ListSessions, NewSession, SendMessage } from "@statewalker/fragment.chat/api";
import { server as chatServer } from "@statewalker/fragment.chat/server";
import agents from "@statewalker/system.agents";
import { server as agentsServer } from "@statewalker/system.agents/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

// each fragment's two halves are built and loaded apart: pair them (a host's loader does the same)
const assistant = withServer(assistantRuntime, assistantServer);
const chat = withServer(chatRuntime, chatServer);
const app = await testApplication([
  l10n,
  workbench,
  withServer(agents, agentsServer),
  assistant,
  chat,
]);
const { id } = await app.run(NewSession, { title: "Plans" }); // { id: "s1", surfaceId: … }
await app.run(ListSessions); // { sessions: [{ id: "s1", title: "Plans", … }] }
await app.run(SendMessage, { id, text: "hello" });
// on plain Node: throws "unavailable: this host does not run agents"; where agents run, once the
// owner chose a model: { events: [{ role: "user", text: "hello" }, { role: "agent", … }] }
```

Its tests pair its halves by its package's entries and take its version from `package.json`: `await fragmentPackage(new URL("..", import.meta.url))` (`@statewalker/core.host.node/testing`). An application includes it by listing `org.statewalker.chat` in `Application.fragments`, beside the assistant and `system.agents` (as `apps/chat/application.ts` does), and its catalog pairs the halves with `withServer(runtime, server, { version })` (`apps/chat/catalog.ts`).

## Test

- `tests/app.test.ts`, on its own test application on plain Node (the fragment, the assistant, `system.agents`, `system.l10n` and `system.workbench`), through its commands: sessions created, kept apart and kept across a sleep, a turn saying why no agents run; renamed and deleted, and not agents' tools; the Sessions view and a session's view showing that reason; a session's view brought to the front; each member's own sessions; a chat held to a collection, without the documents left out, and refused when it is gone. Turns on the harness (each session its thread, compaction, the wiki's tools) are in `apps/chat/tests/agents.test.ts`, on CellB.
- `tests/contract.test.ts`: the fragment and its api, no agent exposure, the assistant's turn required, a session named by its first message; its tokens byte for byte those of the API before `declare(ID)` (`tests/fixtures/api-before.json`); the runtime half alone has no server part and no version, and its package pairs it with both.
- `tests/client.test.tsx`: the client half in jsdom; `tests/rests.test.tsx`: the choice of the documents a chat rests on; `tests/connections.test.tsx`: the outside services it may use; `tests/used.test.tsx`: what was read for an answer.

Its language, with its sidecar, runs in `apps/chat/tests/chat.test.ts`. All on Node: `pnpm test`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`org.statewalker.assistant`](../org.statewalker.assistant), [`org.statewalker.build`](../org.statewalker.build), [`org.statewalker.collections`](../org.statewalker.collections), [`org.statewalker.markdown`](../org.statewalker.markdown), [`org.statewalker.notes`](../org.statewalker.notes), [`org.statewalker.search`](../org.statewalker.search), [`system.agents`](../system.agents), [`system.explorer`](../system.explorer), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.developer`](../org.statewalker.developer), [`org.statewalker.preview`](../org.statewalker.preview), [`apps/assistant`](../../apps/assistant), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/research`](../../apps/research).
<!-- layer:end -->
