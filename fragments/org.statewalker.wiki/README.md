# @statewalker/fragment.wiki

Turns each top-level folder of a Project into a wiki that people and agents can search and ask questions of, with every answer citing the sections it used. Answers and reports can be saved as frozen snapshots, and a Wiki view shows the answer beside its sources.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.wiki/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `wikis` | Wikis | read | agent, mcp |  |
| `search` | Search the Wikis | read | agent, mcp | `no-wiki`, `no-query` |
| `reindex` | Index the Wikis | read |  | `no-wiki` |
| `ask` | Ask the Wikis | read | agent, mcp | `no-wiki`, `no-question` |
| `save-answer` | Save the Answer | write |  | `not-an-answer` |
| `run-report` | Run a Report | write |  | `no-wiki`, `no-questions` |
| `snapshots` | Answers and Reports | read |  |  |
| `snapshot` | Answer or Report | read |  | `no-snapshot` |
| `delete-snapshot` | Delete | write |  | `no-snapshot` |
| `show` | Wiki | read |  |  |

**View types**

`org.statewalker.wiki/viewer`

**Menu items and keys**

- View: Wiki (`show`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.wiki/store` | workspace | any |  |
| `org.statewalker.assistant/plugin` | workspace | any |  |
| `org.statewalker.assistant/questions` | workspace | any |  |

**Halves**

- Server half (its fragment instance): `startReindex`, `requestIndex`, `indexed`, `visible`, `saveSnapshot`, `snapshots`, `snapshot`, `deleteSnapshot`.
- Client half (`../client/client.tsx`): the components `WikiViewer`.
- Host bindings (its server half's context): `ctx.workflows`.

**Requires**

`system.l10n/api` (adapter), `system.files/project` (adapter), `runtime/views` (adapter), `org.statewalker.search/search` (command)
<!-- provides:end -->

- `wikis` lists every top-level folder of every Project but dot folders, with what its index holds. `search` (`{ query, wiki?, limit? }`) returns the sections that match best, each with its document, line range, snippet and citation `[[/<path>#<section>]]`; the search fragment brings each index up to date first. Both are exposed to agents and MCP as reads. `reindex` (`{ wiki?, force? }`) brings an index up to date and reports what it added, updated and removed; it is not exposed.
- `ask` (`{ question, wiki? }`) answers from the sections a search finds: retrieve, compose, verify. When the owner has chosen a model and set its key (system.agents' `Model`), one request goes to that model through the harness's model gateway, with the sources as the system prompt and the question as the user's message. Without it, the answer quotes the best sections. Either way only the citations that resolve to a section found are kept, and an unresolved one leaves the text. It is exposed to agents and MCP as a read.
- Snapshots: `save-answer` (`{ answer }`), `run-report` (`{ title, questions, wiki? }`: each question asked, the answers saved as one report), `snapshots`, `snapshot` (`{ id }`), `delete-snapshot`. They are frozen: a later change of the wiki leaves them as they were. They are each member's own. On a read, an answer that cites what the caller may no longer read is left out. None is exposed.
- The index is the search fragment's: one index per Project, fed by the change stream, filtered per caller at query time. A wiki is searched under its folder, its Markdown and text files only (`extensions`), with each section's text; its sections are the search's blocks (Markdown at its headings, text in paragraph chunks), a section's key its block's. Search ranks them by BM25 (SQLite FTS5). `wikis` counts what the index holds under each wiki's folder, `reindex` brings that part of the index up to date (`org.statewalker.search/reindex`), and a cited section's text is the search's block (`org.statewalker.search/block`), as the caller may read it.
- The background re-index (statewalker-platform#323). A change to a wiki's pages re-indexes it as a job, so the first search after a large change is fast. The runtime half (`background.ts`, the fragment's `start`) hears the change stream (`ProjectChanges`): a change under a top-level folder of a mount (not a dot folder, not a file at the top) marks that wiki. One job at a time indexes the marked wikis, the Workflow `reindex` (`workflow.ts`, `REINDEX_FLOW`): changes that come while it runs wait for it to end, and then one job takes them all. Each wiki is one step: the step asks the fragment's instance, the instance tells the runtime half (`emit`), the runtime half brings that wiki's part of the search index up to date (`org.statewalker.search/reindex` under its folder; only the runtime reaches the files) and answers with an event the step waits for. The job then logs `<wiki>: <n> added, <n> updated, <n> removed` and its progress (one unit per wiki), and its result lists each wiki's report. When it ends, the index holds the change: `wikis` counts it and a search finds it without indexing first.
- Who starts it: the runtime, never a member. Re-indexing is system work, so only admins see the job. A change batch names no author, and the index is the runtime's: it reads every file as the runtime, and every search filters what it answers per caller (`access.check`, agents included). So the job is the runtime's own work (starter `""`): the Jobs views (`system.jobs`) list it, its log and its result for admins (the owner) only, because the log names the wikis, and nobody is notified when it ends. An admin can cancel it: a waiting step ends at once, and no next wiki starts. A host that runs no Workflows indexes the wikis in the runtime half, without a job. If the runtime restarts while it indexes, the step's answer never comes: the job ends as errored after 10 minutes, the next change starts another, and a search brings the index up to date anyway.
- A server half (`server.ts`) keeps the snapshots, so they survive the runtime's sleep, tells which resources a caller may read (`access.check`), starts the re-index jobs (`startReindex`, `ctx.jobs`) and carries their steps to the runtime half and back (`requestIndex`, `indexed`).
- The wiki viewer. The view object `wiki-<user>` (one per member) is opened by `show`, with the wikis as its caller sees them. Its client half (`client/client.tsx`, `WikiViewer`) draws it with `core.ui.view-shadcn` inside `webrun-views-react`'s tree: a wiki picker, an ask field, the answer with its citations as numbered chips and its sources, a cited section's text, and the saved answers and reports in tabs. A source opens in its editor (`system.files/open`); a section shows only if the caller may read it.
- An agent plugin on the assistant's `AgentPlugin` point. It tells every session to search the wikis before reading files and to cite what it uses.
- First questions for a new session, on the assistant's `Questions` point. They come from the documents' names alone (a client or a job several of them name, the latest quarter, the latest meeting, a todo list), so they are ready before anything is indexed. Names that say nothing give one question about each folder.

## Requires

- `@statewalker/fragment.search` (`Search`, `Status`, `Reindex`, `GetBlock`): the application lists the search fragment too, or it fails clearly at start.
- `@statewalker/system.files` (`ProjectFiles`, `ProjectChanges`), `@statewalker/system.l10n` (`L10n`) and the runtime's `Views` and `Jobs`.
- A host that runs Workflows for the background re-index (every host of the platform does), and an application's Worker that exports its fragments' Workflows (`workflows` from `runtimeWorker`, as `apps/chat` does). `system.jobs` shows the jobs to people; it is not needed to run them.
- `@statewalker/fragment.assistant/api` (`AgentPlugin`), for its plugin, and `@statewalker/system.agents/api` (`Model`), used when the application has it. Neither is needed to search or ask.
- `@statewalker/core.sdk`; for the client half, `@statewalker/core.shell.browser` (`useModel`, `runOn`), `@statewalker/core.ui.view-shadcn` and `@statewalker/webrun-views-react`.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import search from "@statewalker/fragment.search";
import runtimeHalf from "@statewalker/fragment.wiki";
import { Ask, SearchWiki } from "@statewalker/fragment.wiki/api";
import { server } from "@statewalker/fragment.wiki/server";
import files from "@statewalker/system.files";
import { WriteFile } from "@statewalker/system.files/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

// its two halves are built and loaded apart: pair them (a host's loader does the same)
const wiki = withServer(runtimeHalf, server);
const app = await testApplication([l10n, workbench, files, search, wiki]);
await app.run(WriteFile, { uri: "resource://notes/guide/setup.md", text: "# Vector index\nThe vector index persists embeddings to disk.\n" });
await app.run(SearchWiki, { query: "vector index" });
// { results: [{ wiki: "notes/guide", path: "setup.md", section: "vector-index", cite: "[[/setup.md#vector-index]]", … }] }
await app.run(Ask, { question: "Where does the vector index keep embeddings?" });
// without a model provider: { text: "Vector index The vector index persists embeddings to disk. [[/setup.md#vector-index]]", citations: [...], mode: "extractive" }
```

Its tests pair the halves by its package's entries (`fragmentPackage`, `@statewalker/core.host.node/testing`); an application's catalog pairs them with `withServer`. An application includes it by listing `org.statewalker.wiki` and `org.statewalker.search` in its `Application.fragments`, as the chat application (`apps/chat/application.ts`) does, so its agent sessions search the user's documents. Its texts in other languages are in the sidecar `org.statewalker.wiki.l10n`.

## Test

- `tests/index.test.ts`: which files are a wiki's documents, and citations written as `[[/path#section]]` and read back (sections, hashing and ranking are tested with the search fragment).
- `tests/contract.test.ts`: its id; agents get only reads; the agent plugin names the search and the citation form; the wiki requires the search fragment.
- `tests/app.test.ts`, on its own test application (`system.l10n`, `system.workbench`, `system.files`, `org.statewalker.search`, `system.agents`, `org.statewalker.assistant`, `org.statewalker.chat` and the fragment, Node): an application without the search fragment fails clearly; which folders are wikis; a search indexes first and cites sections; the index follows changes and deletions and is the search fragment's own; search is an agent's read and the agent is told to use it; hidden documents and wikis are never answered; the viewer asks, shows citations and their sections, saves, and opens a source.
- `tests/ask.test.ts`: without a provider an answer quotes the sections found; with the owner's model (statewalker-ai's scripted model over HTTP, told what to answer with `SAY`), one request carries the sources and the question with her key and no tools, the model's answer keeps the citation that resolves and drops the one found nowhere, and a question that finds nothing never reaches the model; answers and reports are saved, frozen, listed, read and deleted, across a sleep; `ask` is an agent's read, saving is not.
- `tests/reindex-job.test.ts`, on the test application of `tests/app-catalog.ts` and `tests/app.ts` (`system.l10n`, `system.workbench`, `system.files`, `system.jobs`, `org.statewalker.search` and the fragment, Node; alice the owner, bob a viewer, an agent for alice): a change to a wiki's pages starts a job of the runtime's, with its title, log, progress and result, and when it ends the index holds the change; edits and deletions; changes coalesced into jobs that never overlap; no job for a file at the top or a dot folder; search stays filtered per caller (viewer, agent) and the job is seen by admins only; a change after a sleep starts a job again.
- `tests/hosts/` and `tests/hosts.test.ts`: the same test application on every host (`node tests/hosts/run.ts node|workerd|cellb|bun|browser|cloudflare`, in CI's matrix; in process in `tests/hosts.test.ts`): a change starts a job of the runtime's, and when it ends the count and a search hold it; again after a sleep; a viewer's search leaves out what a rule hides from them, and the job is not theirs to see.
- `tests/client.test.tsx` (jsdom): the viewer's client half.
- Its languages, with the sidecar, run in `apps/chat/tests/wiki.test.ts`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`org.statewalker.assistant`](../org.statewalker.assistant), [`org.statewalker.search`](../org.statewalker.search), [`system.agents`](../system.agents), [`system.files`](../system.files), [`system.l10n`](../system.l10n).
- Used by: [`apps/chat`](../../apps/chat).
<!-- layer:end -->
