# @statewalker/fragment.wiki

Turns each top-level folder of a Project into a wiki that people and agents can search and ask questions of, with every answer citing the sections it used. Answers and reports can be saved as frozen snapshots, and a Wiki view shows the answer beside its sources.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.wiki/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `wikis` | Wikis | read | agent, mcp |  |
| `search` | Search the Documents | read | agent, mcp | `no-wiki`, `no-query` |
| `reindex` | Index the Wikis | read |  | `no-wiki` |
| `ask` | Ask the Wikis | read | agent, mcp | `no-wiki`, `no-collection`, `no-question`, `unavailable` |
| `save-answer` | Save the Answer | write |  | `not-an-answer` |
| `run-report` | Run a Report | write |  | `no-wiki`, `no-questions`, `unavailable` |
| `snapshots` | Answers and Reports | read |  |  |
| `snapshot` | Answer or Report | read |  | `no-snapshot` |
| `delete-snapshot` | Delete a Saved Answer | write |  | `no-snapshot` |
| `restore-snapshot` | Bring a Deleted Answer Back | write |  | `no-snapshot` |
| `show` | Wiki | read |  | `no-snapshot` |

**View types**

`org.statewalker.wiki/ask-result`, `org.statewalker.wiki/search-result`, `org.statewalker.wiki/viewer`

**Menu items and keys**

- View: Wiki (`show`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.wiki/store` | workspace | any |  |
| `org.statewalker.wiki/answers` | workspace | any |  |
| `org.statewalker.assistant/plugin` | workspace | any |  |
| `system.workbench/findable` | workspace | any |  |
| `org.statewalker.assistant/questions` | workspace | any |  |

**Halves**

- Server part (its fragment instance): `visible`, `saveSnapshot`, `snapshots`, `snapshot`, `deleteSnapshot`, `restoreSnapshot`, `alarm`.
- Client half (`../client/client.tsx`): the components `WikiViewer`, `WikiAnswer`.

**Requires**

`system.l10n/api` (adapter), `system.files/project` (adapter), `runtime/views` (adapter), `org.statewalker.search/search` (command)
<!-- provides:end -->

- `wikis` lists every top-level folder of every Project but dot folders, with what its index holds and how many of its documents could not be read (`unread`). `search` (`{ query, wiki?, limit?, size? }`) returns the sections that match best, each with its document, its place in it (lines in a text, else the page, the slide, or the sheet and rows), snippet and citation `[[/<path>#<section>]]`, and with `size` its text, all of them cut to so many characters together as the search fragment cuts them; the search fragment brings each index up to date first. Both are exposed to agents and MCP as reads. `reindex` (`{ wiki?, force? }`) brings an index up to date and reports what it added, updated and removed; it is not exposed.
- `ask` (`{ question, wiki?, collection?, steps? }`) answers from the sections a search finds: retrieve, compose, verify. When the owner has chosen a model and set its key (system.agents' `Model`), that model is asked through the harness's model gateway, with the twelve best sources, cut to 12,000 characters, as the system prompt and the question as the user's message. When they do not answer, the model names other words, and it is asked again with what they find: three searches at most, never twice for the same words, and after the last it has to answer. Most questions take one request. Without it, the answer quotes the best sections. A model that cannot answer (its provider refuses, or the owner's vault is locked and no page of hers is open) fails it as `unavailable`, with why. Either way only the citations that resolve to a section found are kept, and an unresolved one leaves the text. `steps` is a key under which the runtime tells the viewer which step the question is at (`steps.ts`), to the asking member alone. `unread` says how many documents of the wikis asked could not be read, as the caller sees them. It is exposed to agents and MCP as a read. With `collection` (the URI of a collection of `org.statewalker.collections`) it answers from that collection's documents instead of the wikis', in whatever project and folder they are: every search is held to them by the caller's narrowed rights (`collected.ts`), and a citation's path is `<project>/<path>`.
- Snapshots: `save-answer` (`{ answer }`), `run-report` (`{ title, questions, wiki? }`: each question asked, the answers saved as one report), `snapshots`, `snapshot` (`{ id }`), `delete-snapshot`, whose notice offers Undo for a day (`restore-snapshot`). They are frozen: a later change of the wiki leaves them as they were. They are each member's own. On a read, an answer that cites what the caller may no longer read is left out. None is exposed.
- The index is the search fragment's: one index per Project, fed by the change stream, filtered per caller at query time. A wiki is searched under its folder, its documents only (`extensions`: Markdown, text, PDF, Word, Excel, PowerPoint, OpenDocument and EPUB files; not code or data), with each section's text; its sections are the search's blocks (Markdown and Word at their headings, text in paragraph chunks, PDF by page, a presentation by slide, an e-book by chapter, a workbook by sheet and rows). A kind of file is read through system.files' `MarkdownAdapter`, so Office, PDF and EPUB files are searched where the application has the fragments that read them, a section's key its block's. Search ranks them by BM25 (SQLite FTS5). `wikis` counts what the index holds under each wiki's folder, `reindex` brings that part of the index up to date (`org.statewalker.search/reindex`), and a cited section's text is the search's block (`org.statewalker.search/block`), as the caller may read it.
- **The index follows the pages.** The first change of a wiki since the runtime woke has the search bring that wiki's part of its index up to date, in the background (`background.ts`, on `ProjectChanges`). From then on the chain of `org.statewalker.build` that fills the index follows each change by itself, so the first search after a large change is fast. Dot folders and files at the top of a mount are left out.
- The runtime asks for this, never a member: a change batch names no author, and the index is the runtime's. It reads every file as the runtime, and every search filters what it answers per caller (`access.check`, agents included). A long indexing goes on as the chain's own job, which only admins see.
- A server part (`server.ts`) keeps the snapshots, so they survive the runtime's sleep, and tells which resources a caller may read (`access.check`).
- The wiki viewer. The view object `wiki-<user>` (one per member) is opened by `show`, with the wikis as its caller sees them. Its client half (`client/client.tsx`, `WikiViewer`) draws it with `core.ui.view-shadcn` inside `webrun-views-react`'s tree: a wiki picker, an ask field, the step a question is at (searching, reading the sections found, searching again and for what), the answer, drawn from its Markdown, with its citations as numbered chips and its sources, a cited section's text, and the saved answers and reports in tabs. Save and Index again are in the page's toolbox and menus too, and the Outline lists the answer, its sources and what is saved, and goes to each. When documents could not be read, it says how many, and lists them with why (the search's `unread`), which the page asks for itself: their names are never in the view's data. A source opens in its editor at the section cited, in a new tab with Ctrl or Command; a section shows only if the caller may read it. A viewer (a member who only reads) asks, and sees a source's text here; opening a file, saving and indexing again are not offered to them.
- **An answer kept as a page.** Where the application has `org.statewalker.sites`, Add to a Site… under an answer (and in the page's menus) keeps it as a page of a site the person picks: its citations become numbered ones, each with the sentence of its section nearest to what the answer says, read as the person. The site's own command checks them (`add-page`). It is not offered to a viewer.
- The views of its answers (`resultView`): `ask` shows the answer with its numbered citations and sources (`WikiAnswer`), `search` the sections found, as the search fragment draws them. Another view embeds them with a target, and a chat shows them under the agent's calls.
- An agent plugin on the assistant's `AgentPlugin` point. It tells every session to search the wikis before reading files, for how much text, and again with other words when that does not answer, and to cite what it uses.
- First questions for a new session, on the assistant's `Questions` point. They come from the documents' names alone (a client or a job several of them name, the latest quarter, the latest meeting, a todo list), so they are ready before anything is indexed. Names that say nothing give one question about each folder.
- An answer that names no source says so.

## Requires

- `@statewalker/fragment.search` (`Search`, `Status`, `Reindex`, `GetBlock`): the application lists the search fragment too, and `org.statewalker.build` for it, or it fails clearly at start.
- `@statewalker/system.files` (`ProjectFiles`, `ProjectChanges`), `@statewalker/system.l10n` (`L10n`) and the runtime's `Views`.
- `@statewalker/fragment.assistant/api` (`AgentPlugin`), for its plugin, and `@statewalker/system.agents/api` (`Model`), used when the application has it. Neither is needed to search or ask.
- `@statewalker/fragment.sites/api` (`AddPage`), used when the application has it.
- `@statewalker/fragment.collections/api` (`ListDocuments`), for a question asked of a collection, used when the application has it.
- `@statewalker/core.sdk`; for the client half, `@statewalker/core.shell.browser` (`useModel`, `runOn`), `@statewalker/core.ui.view-shadcn` and `@statewalker/webrun-views-react`.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import search from "@statewalker/fragment.search";
import { server as searchServer } from "@statewalker/fragment.search/server";
import runtimeHalf from "@statewalker/fragment.wiki";
import { Ask, SearchWiki } from "@statewalker/fragment.wiki/api";
import { server } from "@statewalker/fragment.wiki/server";
import files from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import { WriteFile } from "@statewalker/system.files/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

// its two halves are built and loaded apart: pair them (a host's loader does the same)
const wiki = withServer(runtimeHalf, server);
const app = await testApplication([
  l10n,
  workbench,
  withServer(files, filesServer),
  withServer(search, searchServer),
  wiki,
]);
await app.run(WriteFile, { uri: "resource://notes/guide/setup.md", text: "# Vector index\nThe vector index persists embeddings to disk.\n" });
await app.run(SearchWiki, { query: "vector index" });
// { results: [{ wiki: "notes/guide", path: "setup.md", section: "vector-index", cite: "[[/setup.md#vector-index]]", … }] }
await app.run(Ask, { question: "Where does the vector index keep embeddings?" });
// of a collection's documents instead, from any project: { question, collection: "resource://notes/collections/papers.collection.json" }
// without a model provider: { text: "Vector index The vector index persists embeddings to disk. [[/setup.md#vector-index]]", citations: [...], mode: "extractive" }
```

Its tests pair the halves by its package's entries (`fragmentPackage`, `@statewalker/core.host.node/testing`); an application's catalog pairs them with `withServer`. An application includes it by listing `org.statewalker.wiki` and `org.statewalker.search` in its `Application.fragments`, as the chat application (`apps/chat/application.ts`) does, so its agent sessions search the user's documents. Its texts in other languages are in the sidecar `org.statewalker.wiki.l10n`.

## Test

- `tests/index.test.ts`: which files are a wiki's documents, and citations written as `[[/path#section]]` and read back (sections, hashing and ranking are tested with the search fragment).
- `tests/contract.test.ts`: its id; agents get only reads; the agent plugin names the search and the citation form; the wiki requires the search fragment.
- `tests/app.test.ts`, on its own test application (`system.l10n`, `system.workbench`, `system.files`, `org.statewalker.build`, `org.statewalker.search`, `system.agents`, `org.statewalker.assistant`, `org.statewalker.chat` and the fragment, Node): an application without the search fragment fails clearly; which folders are wikis; a search indexes first and cites sections; the index follows changes and deletions and is the search fragment's own; search is an agent's read and the agent is told to use it; hidden documents and wikis are never answered; the viewer asks, shows the step it is at, shows citations and their sections, saves, and opens a source.
- `tests/ask.test.ts`: without a provider an answer quotes the sections found; with the owner's model (statewalker-ai's scripted model over HTTP, told what to answer with `SAY`), one request carries the sources and the question with her key, and the model's answer keeps the citation that resolves and drops the one found nowhere; where the sources do not answer it searches again with the model's words, three times at most, never twice for the same, and a question that finds nothing is said to find nothing; a search gives its texts cut to a size; asked of a collection, it answers from its documents alone, in any project, and says so when there is no such collection; answers and reports are saved, frozen, listed, read and deleted, across a sleep; `ask` is an agent's read, saving is not.
- `tests/reindex-job.test.ts`, on the test application of `tests/app-catalog.ts` and `tests/app.ts` (`system.l10n`, `system.workbench`, `system.files`, `system.jobs`, `org.statewalker.build`, `org.statewalker.search` and the fragment, Node; alice the owner, bob a viewer, an agent for alice): a change to a wiki's pages starts a job of the runtime's, with its title, log, progress and result, and when it ends the index holds the change; edits and deletions; changes coalesced into jobs that never overlap; no job for a file at the top or a dot folder; search stays filtered per caller (viewer, agent) and the job is seen by admins only; a change after a sleep starts a job again.
- `tests/hosts/` and `tests/hosts.test.ts`: the same test application on every host (`node tests/hosts/run.ts node|workerd|cellb|bun|browser|cloudflare`, in CI's matrix; in process in `tests/hosts.test.ts`): a change starts a job of the runtime's, and when it ends the count and a search hold it; again after a sleep; a viewer's search leaves out what a rule hides from them, and the job is not theirs to see.
- `tests/keep.test.ts`: an answer's citations as numbers and words, and an answer kept as a page of a site from the viewer.
- `tests/client.test.tsx` (jsdom): the viewer's client half.
- Its languages, with the sidecar, run in `apps/chat/tests/wiki.test.ts`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`org.statewalker.assistant`](../org.statewalker.assistant), [`org.statewalker.collections`](../org.statewalker.collections), [`org.statewalker.markdown`](../org.statewalker.markdown), [`org.statewalker.search`](../org.statewalker.search), [`org.statewalker.sites`](../org.statewalker.sites), [`system.agents`](../system.agents), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.scripts`](../org.statewalker.scripts), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
