# @statewalker/fragment.wiki

The fragment `org.statewalker.wiki`: every top-level folder of a project is a wiki, its sections kept in the search fragment's index (`org.statewalker.search`, statewalker-root#862). Its search is an agent tool. This is sandclaw's `wiki.core` and wiki-viewer on the platform (statewalker-platform#313).

## Provides

- Commands, `org.statewalker.wiki/<local>`. `wikis` lists every top-level folder of every project but dot folders, with what its index holds. `search` (`{ query, wiki?, limit? }`) returns the sections that match best, each with its document, line range, snippet and citation `[[/<path>#<section>]]`; the search fragment brings each index up to date first. Both are exposed to agents and MCP as reads. `reindex` (`{ wiki?, force? }`) brings an index up to date and reports what it added, updated and removed; it is not exposed.
- `ask` (`{ question, wiki? }`) answers from the sections a search finds, like wiki.core's lean query: retrieve, compose, verify. With the model proxy set, one step goes to the provider, with the sources as a system message and the question as the user's. Without it, the answer quotes the best sections. Either way only the citations that resolve to a section found are kept, and an unresolved one leaves the text. It is exposed to agents and MCP as a read.
- Snapshots, like wiki.core's: `save-answer` (`{ answer }`), `run-report` (`{ title, questions, wiki? }`: each question asked, the answers saved as one report), `snapshots`, `snapshot` (`{ id }`), `delete-snapshot`. They are frozen: a later change of the wiki leaves them as they were. They are each member's own. On a read, an answer that cites what the caller may no longer read is left out. None is exposed.
- The index is the search fragment's (statewalker-root#862): one index per project, fed by the change stream, filtered per caller at query time. A wiki is searched under its folder, its Markdown and text files only (`extensions`), with each section's text; its sections are the search's blocks (Markdown at its headings, text in paragraph chunks), a section's key its block's. Search ranks them by BM25 (SQLite FTS5). `wikis` counts what the index holds under each wiki's folder, `reindex` brings that part of the index up to date (`org.statewalker.search/reindex`), and a cited section's text is the search's block (`org.statewalker.search/block`), as the caller may read it.
- A server half (`server.ts`) keeps the snapshots, so they survive the runtime's sleep, and tells which resources a caller may read (`access.check`).
- The wiki viewer (sandclaw's wiki-viewer in one view). The view object `wiki-<user>` (type `org.statewalker.wiki/viewer`, one per member) is opened by `show` or View › Wiki, with the wikis as its caller sees them. Its client half (`client/client.tsx`, `WikiViewer`) draws it with `ui.view.shadcn` inside `webrun-views-react`'s tree: a wiki picker, an ask field, the answer with its citations as numbered chips and its sources, a cited section's text, and the saved answers and reports in tabs. A source opens in its editor (`system.files/open`); a section shows only if the caller may read it.
- An agent plugin on the assistant's `AgentPlugin` point. It tells every session to search the wikis before reading files and to cite what it uses.

## Requires

- `@statewalker/fragment.search/api` (`Search`, `Status`, `Reindex`, `GetBlock`: the application lists the search fragment too), `@statewalker/system.files` (`ProjectFiles`), `@statewalker/system.l10n` (`L10n`), `@statewalker/fragment.assistant/api` (`AgentPlugin`), `@statewalker/fragment.model-proxy/api` (`ModelProxy`, when the application has it).
- `@statewalker/core.kernel`; client half: `@statewalker/core.workbench.view-shadcn` (`useModel`, `runOn`), `@statewalker/ui.view.shadcn`, `@statewalker/webrun-views-react`.

## Use

The chat application (`apps/chat/application.ts`) includes it, so its agent sessions search the user's documents. Its texts in other languages are in the sidecar `org.statewalker.wiki.l10n`.

## Test

`tests/index.test.ts`: citations and which files are a wiki's documents, as pure functions (sections, hashing and ranking are tested with the search fragment). `tests/contract.test.ts`: the fragment and its api. `tests/client.test.tsx`: the viewer's client half in jsdom. On its own test application (the fragment, the search fragment, system.files, the assistant, the chat, system.l10n, system.workbench and the model proxy; `@statewalker/core.host.node/testing`), through its commands: indexing on the search fragment, search, access, the agent tool and the viewer in `tests/app.test.ts`; questions, a stub provider and snapshots in `tests/ask.test.ts`. Its language, with its sidecar, runs in `apps/chat/tests/wiki.test.ts`. Run them with `pnpm test`.
