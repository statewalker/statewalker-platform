# @statewalker/fragment.wiki

Turns each top-level folder of a Project into a wiki that people and agents can search and ask questions of, with every answer citing the sections it used. Answers and reports can be saved as frozen snapshots, and a Wiki view shows the answer beside its sources.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.wiki/<name>`)

| Command | Title | Access | Exposed to |
| --- | --- | --- | --- |
| `wikis` | Wikis | read | agent, mcp |
| `search` | Search the Wikis | read | agent, mcp |
| `reindex` | Index the Wikis | read |  |
| `ask` | Ask the Wikis | read | agent, mcp |
| `save-answer` | Save the Answer | write |  |
| `run-report` | Run a Report | write |  |
| `snapshots` | Answers and Reports | read |  |
| `snapshot` |  | read |  |
| `delete-snapshot` | Delete | write |  |
| `show` | Wiki | read |  |

**View types**

`org.statewalker.wiki/viewer`

**Menu items and keys**

- View: Wiki (`show`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.assistant/plugin` | workspace | any |  |

**Halves**

- Server half (its fragment instance): `visible`, `saveSnapshot`, `snapshots`, `snapshot`, `deleteSnapshot`.
- Client half (`../client/client.tsx`): the components `WikiViewer`.

**Requires**

`system.l10n/api` (adapter), `system.files/project` (adapter), `runtime/views` (adapter), `org.statewalker.search/search` (command)
<!-- provides:end -->

- `wikis` lists every top-level folder of every Project but dot folders, with what its index holds. `search` (`{ query, wiki?, limit? }`) returns the sections that match best, each with its document, line range, snippet and citation `[[/<path>#<section>]]`; the search fragment brings each index up to date first. Both are exposed to agents and MCP as reads. `reindex` (`{ wiki?, force? }`) brings an index up to date and reports what it added, updated and removed; it is not exposed.
- `ask` (`{ question, wiki? }`) answers from the sections a search finds: retrieve, compose, verify. With the model proxy set, one step goes to the provider, with the sources as a system message and the question as the user's. Without it, the answer quotes the best sections. Either way only the citations that resolve to a section found are kept, and an unresolved one leaves the text. It is exposed to agents and MCP as a read.
- Snapshots: `save-answer` (`{ answer }`), `run-report` (`{ title, questions, wiki? }`: each question asked, the answers saved as one report), `snapshots`, `snapshot` (`{ id }`), `delete-snapshot`. They are frozen: a later change of the wiki leaves them as they were. They are each member's own. On a read, an answer that cites what the caller may no longer read is left out. None is exposed.
- The index is the search fragment's: one index per Project, fed by the change stream, filtered per caller at query time. A wiki is searched under its folder, its Markdown and text files only (`extensions`), with each section's text; its sections are the search's blocks (Markdown at its headings, text in paragraph chunks), a section's key its block's. Search ranks them by BM25 (SQLite FTS5). `wikis` counts what the index holds under each wiki's folder, `reindex` brings that part of the index up to date (`org.statewalker.search/reindex`), and a cited section's text is the search's block (`org.statewalker.search/block`), as the caller may read it.
- A server half (`server.ts`) keeps the snapshots, so they survive the runtime's sleep, and tells which resources a caller may read (`access.check`).
- The wiki viewer. The view object `wiki-<user>` (one per member) is opened by `show`, with the wikis as its caller sees them. Its client half (`client/client.tsx`, `WikiViewer`) draws it with `ui.view.shadcn` inside `webrun-views-react`'s tree: a wiki picker, an ask field, the answer with its citations as numbered chips and its sources, a cited section's text, and the saved answers and reports in tabs. A source opens in its editor (`system.files/open`); a section shows only if the caller may read it.
- An agent plugin on the assistant's `AgentPlugin` point. It tells every session to search the wikis before reading files and to cite what it uses.

## Requires

- `@statewalker/fragment.search` (`Search`, `Status`, `Reindex`, `GetBlock`): the application lists the search fragment too, or it fails clearly at start.
- `@statewalker/system.files` (`ProjectFiles`), `@statewalker/system.l10n` (`L10n`) and the runtime's `Views`.
- `@statewalker/fragment.assistant/api` (`AgentPlugin`), for its plugin, and `@statewalker/fragment.model-proxy/api` (`ModelProxy`), used when the application has it. Neither is needed to search or ask.
- `@statewalker/core.kernel`; for the client half, `@statewalker/core.workbench.view-shadcn` (`useModel`, `runOn`), `@statewalker/ui.view.shadcn` and `@statewalker/webrun-views-react`.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import search from "@statewalker/fragment.search";
import wiki from "@statewalker/fragment.wiki";
import { Ask, SearchWiki } from "@statewalker/fragment.wiki/api";
import files from "@statewalker/system.files";
import { WriteFile } from "@statewalker/system.files/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

const app = await testApplication([l10n, workbench, files, search, wiki]);
await app.run(WriteFile, { uri: "resource://notes/guide/setup.md", text: "# Vector index\nThe vector index persists embeddings to disk.\n" });
await app.run(SearchWiki, { query: "vector index" });
// { results: [{ wiki: "notes/guide", path: "setup.md", section: "vector-index", cite: "[[/setup.md#vector-index]]", … }] }
await app.run(Ask, { question: "Where does the vector index keep embeddings?" });
// without a model provider: { text: "Vector index The vector index persists embeddings to disk. [[/setup.md#vector-index]]", citations: [...], mode: "extractive" }
```

An application includes it by listing `org.statewalker.wiki` and `org.statewalker.search` in its `Application.fragments`, as the chat application (`apps/chat/application.ts`) does, so its agent sessions search the user's documents. Its texts in other languages are in the sidecar `org.statewalker.wiki.l10n`.

## Test

- `tests/index.test.ts`: which files are a wiki's documents, and citations written as `[[/path#section]]` and read back (sections, hashing and ranking are tested with the search fragment).
- `tests/contract.test.ts`: its id; agents get only reads; the agent plugin names the search and the citation form; the wiki requires the search fragment.
- `tests/app.test.ts`, on its own test application (`system.l10n`, `system.workbench`, `system.files`, `org.statewalker.search`, `org.statewalker.model-proxy`, `org.statewalker.assistant`, `org.statewalker.chat` and the fragment, Node): an application without the search fragment fails clearly; which folders are wikis; a search indexes first and cites sections; the index follows changes and deletions and is the search fragment's own; search is an agent's read and the agent is told to use it; hidden documents and wikis are never answered; the viewer asks, shows citations and their sections, saves, and opens a source.
- `tests/ask.test.ts`: without a provider an answer quotes the sections found; with a stub provider the model answers and a citation found nowhere is dropped; answers and reports are saved, frozen, listed, read and deleted, across a sleep; `ask` is an agent's read, saving is not.
- `tests/client.test.tsx` (jsdom): the viewer's client half.
- Its languages, with the sidecar, run in `apps/chat/tests/wiki.test.ts`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 7 of 8: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.kernel`](../../packages/core.kernel), [`core.workbench.view-shadcn`](../../packages-react/core.workbench.view-shadcn), [`org.statewalker.assistant`](../org.statewalker.assistant), [`org.statewalker.model-proxy`](../org.statewalker.model-proxy), [`org.statewalker.search`](../org.statewalker.search), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`ui.view.shadcn`](../../packages-react/ui.view.shadcn).
- Used by: [`apps/chat`](../../apps/chat).
<!-- layer:end -->
