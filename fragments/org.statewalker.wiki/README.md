# @statewalker/fragment.wiki

The fragment `org.statewalker.wiki`: every top-level folder of a project is a wiki, which indexes itself whenever it is used. Its search is an agent tool. This is sandclaw's `wiki.core` and wiki-viewer on the platform (statewalker-platform#313).

## Provides

- Commands, `org.statewalker.wiki/<local>`. `wikis` lists every top-level folder of every project but dot folders, with what its index holds. `search` (`{ query, wiki?, limit? }`) returns the sections that match best, each with its document, line range, snippet and citation `[[/<path>#<section>]]`; it brings each wiki's index up to date first. Both are exposed to agents and MCP as reads. `reindex` (`{ wiki?, force? }`) brings an index up to date and reports what it added, updated and removed; it is not exposed.
- The index. A wiki's Markdown and text files are split into sections: Markdown at its headings, text into paragraph chunks. The index is incremental. A file whose mtime and size are unchanged is not read again, one whose text hashes the same is not split again, and a deleted file leaves the index. Files are listed and read through `system.files`' commands, as the caller. Search ranks the sections by BM25 over their text and title (`src/index-core.ts`).
- A server half (`server.ts`) keeps the index, one key per document, so it survives the runtime's sleep. A search answers only what the caller may read (`access.check`).
- An agent plugin on the assistant's `AgentPlugin` point. It tells every session to search the wikis before reading files and to cite what it uses.

## Requires

- `@statewalker/system.files` (`ListFiles`, `ReadFile`), `@statewalker/system.l10n` (`L10n`), `@statewalker/fragment.assistant/api` (`AgentPlugin`).
- `@statewalker/core.kernel`.

## Use

The chat application (`apps/platform-model/apps/chat.ts`) includes it, so its agent sessions search the user's documents.

## Test

`tests/index.test.ts`: sections, hashing, ranking, snippets and citations as pure functions. `tests/contract.test.ts`: the fragment and its api. Indexing, search and the agent tool run in `apps/platform-model/test/wiki.test.ts`. Run them with `pnpm test`.
