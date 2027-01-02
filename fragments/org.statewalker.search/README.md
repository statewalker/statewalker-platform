# @statewalker/fragment.search

Search by words, by parts of words and by meaning over the files of every Project and Mount a user can see: people search from a Search view, agents and MCP through commands, and each answer holds only what its caller may read. No language model or outside service takes part. It covers every file the application can read as text: notes, data and code, and Word, Excel, PowerPoint, OpenDocument and PDF files where their fragments are there. The indexes follow file changes on their own, and the wiki keeps its index here.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.search/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `search` | Search | read | agent, mcp | `nothing-there` |
| `find-similar` | Find Similar | read | agent, mcp | `nothing-there`, `nothing-to-compare`, `no-meaning` |
| `search-pattern` | Search by Pattern | read | agent, mcp | `nothing-there`, `bad-pattern` |
| `status` | Search Indexes | read | agent, mcp | `nothing-there` |
| `unread` | Files Not Read | read | agent, mcp | `nothing-there` |
| `reindex` | Index Again | read | agent, mcp | `nothing-there` |
| `create-index` | Create Index | write | agent, mcp | `not-a-project`, `several-projects`, `bad-manifest` |
| `update-index` | Change Index | write | agent, mcp | `not-a-project`, `several-projects`, `bad-manifest`, `no-index` |
| `remove-index` | Remove Index | write | agent, mcp | `not-a-project`, `several-projects`, `nobody-to-ask`, `bad-manifest` |
| `block` | Block | read | agent, mcp |  |
| `find-commands` | Find Commands | read | agent, mcp | `bad-pattern` |
| `show` | Search | read |  |  |
| `show-indexes` | Indexes | read | agent |  |

**View types**

`org.statewalker.search/search-result`, `org.statewalker.search/find-similar-result`, `org.statewalker.search/search-pattern-result`, `org.statewalker.search/view`, `org.statewalker.search/indexes`

**Menu items and keys**

- View: Search (`show`, key `Ctrl+Shift+F`)
- the settings dialog: Indexes (`show-indexes`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.search/store` | workspace | any |  |
| `org.statewalker.search/index` | workspace | any |  |
| `org.statewalker.search/command-index` | workspace | any |  |
| `org.statewalker.search/meaning` | workspace | any |  |
| `org.statewalker.build/step` | workspace | any |  |
| `org.statewalker.build/step` | workspace | any |  |
| `org.statewalker.build/step` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `org.statewalker.search/meaning` | `true` | Search by meaning (boolean, group `search`) |
| `org.statewalker.search/parts` | `false` | Search by parts of words (boolean, group `search`) |

**Halves**

- Server part (its fragment instance): `putCommands`, `findCommands`, `put`, `remove`, `cut`, `embed`, `model`, `follow`, `choice`, `dropVectors`, `drops`, `scanned`, `indexed`, `late`, `compare`, `keep`, `status`, `visible`, `search`, `meaningModel`, `closest`, `similar`, `files`.
- Client half (`../client/client.tsx`): the components `SearchPanel`, `SearchHits`, `SearchLines`, `IndexesPanel`.
- Host bindings (its server part's context): `ctx.shipped`.

**Requires**

`system.l10n/api` (adapter), `org.statewalker.build/products` (adapter), `system.files/project` (adapter), `runtime/views` (adapter)
<!-- provides:end -->

- `search` (`{ query, under?, folders?, limit?, extensions?, by?, text?, size? }`) returns the blocks that match best, everywhere the caller sees, under a folder, or under several folders in one order (scores of two searches do not compare), each with its document (`uri`, its `project`, its `path` in it), its `key`, `title`, place in the file (lines, a page, a slide, or a sheet and its rows), score, snippet and what found it (`by`: `words`, `meaning` or both, or `parts` where the words are only parts of others), and its text with `text: true`. `size` (500 to 100,000 characters) gives the texts too, cut to so many characters together: the short ones whole, a long one around the words asked for, in whole lines, a table's rows under its header. `by` names the only indexes to ask (`words`, `parts`, `meaning`); one that a project does not have finds nothing there. `status` (`{ under? }`) lists the indexes: whether each is on (`on`), its `kinds`, the files it takes, how many documents it holds that the caller may read and how many of them each kind has, whether it is being brought up to date (`working`) and how many files a step failed on (`failed`). `reindex` (`{ under?, force?, wait? }`) brings the indexes (or the files under a folder) up to date and reports what it added, updated and removed, counting only what the caller may read. With `wait: false` it answers at once with the projects it `started`, and the work goes on by itself; `status` then tells how far it is. `force` reads every file again. It is a person's: their own token may ask for it by any client, MCP ones too, and a token narrowed for an agent is refused (403). `block` (`{ uri, key? }`) is a block with its text as the caller may read it. All of them are exposed to agents and MCP as reads. Their tags group them: `search.files` holds `search`, `block`, `search-pattern` (`search.files.pattern`) and `find-similar` (`search.files.similar`), `indexes.inspect` holds `status` and `unread`, `indexes.refresh` holds `reindex` and `indexes.manage` the three commands below, so `find-commands` with the tag `indexes` gives an agent all that is about indexes. There is no symbol index: an editor gets symbols from its language service.
- Summaries. Where another fragment writes what a file is about (`SUMMARIES` of the chain, as [`org.statewalker.summaries`](../org.statewalker.summaries) does), the file is found by that too. Such a result has `summary: true`, the summary as its text and no place in the file: it tells which document to open, and is never one to cite. At most three of them come beside the `limit` sections, only of files none of whose sections was found, and their texts get what the sections leave of `size`: a summary takes no section's place. `summaries: false` leaves them out.
- `find-commands` (`{ query?, pattern?, category?, tags?, limit? }`) finds the application's commands an agent may ask for, each with what it takes to call it: its title, description, categories, tags, access and the schema of its arguments. By `query` it looks in their words, parts of words and, with a model, meaning, in one order (reciprocal rank fusion); by `pattern`, a simple regular expression (no groups, one repetition; `bad-pattern` otherwise); `category` and `tags` narrow it, a tag with those under it; with none of these it lists the categories. It is exposed to agents alone, and names only commands the caller's level and token allow. The index (`commands-index.ts`, the `CommandIndex` adapter) holds the commands' own words and is brought up to date at the start of the runtime and before a search whenever the registry changed, so a fragment installed while the runtime runs is found at once.
- `find-similar` (`{ uri?, key?, text?, under?, limit? }`) compares a document, one of its sections (`key`) or a `text` with the vectors, and returns the closest documents, each once, by its closest section, and never the document itself. Of a long document its first 40,000 characters are compared. Where search by meaning is not on it says `no-meaning`.
- `search-pattern` (`{ pattern, ignoreCase?, under?, extensions?, limit? }`) finds the lines a regular expression matches, as grep does, in every file that has an index: each with its document, its section, and its number in the file (`line`), or the page or the rows where a document has no lines. A pattern that could take long is refused (`bad-pattern`): it has no groups and one repetition, and only the first 4,000 characters of a line are looked at. The files are read one after the other for at most 5 seconds; `partial` says that there may be more. Where search by parts of words is on, its index first leaves out the files that hold none of the pattern's words, so a large project is searched much faster; without it every file is read. That index holds texts in pieces of 2,000 characters: a word cut between two of them, in a longer line without a space, can be missed.
- The choice of a project's index. `create-index` (`{ project, kinds?, extensions?, exclude? }`) gives a project its index and starts to fill it, `update-index` (the same input) changes what it is made of, and `remove-index` (`{ project, kinds? }`) drops it, or some of its kinds, and leaves it off. The kinds are `words` (every index has it), `meaning` and `parts`; `extensions` names the only files it takes, and `exclude` the folders it leaves out. Only what differs is made or dropped, and the files stay as they are. They are for who may write the project, agents too. The choice is kept in the project's manifest, as its settings `org.statewalker.search/indexed`, `/meaning`, `/parts`, `/extensions` and `/exclude`, so it goes with the project, and a manifest edited by hand is heeded as well. While a manifest is damaged, the last choice stays. A project is named by its name or its folder; a name that several have is refused with their folders (`several-projects`). `status` tells `extensions` and `exclude` only to who may read the manifest, since they name folders. What a manifest leaves out is the application's settings; a project without any of them has an index.
- The indexes. One per Project, a folder with `.project/manifest.json` or a declared one (core.sdk's `Projects`), and one per Mount for its files outside its Projects. They are filled by the chain of `org.statewalker.build` (`steps.ts`): it reads each file through its `MarkdownAdapter`, whatever its type, and cuts its sections into pieces, and this fragment's three steps put the pieces into the index of words, the one of parts of words and the one of vectors. A section keeps its `key` (a heading's slug, `p<n>` for a paragraph chunk, `page-<n>`…), and is found once however many pieces it has. What a scan covers, its limits and when a project is scanned are the chain's. A search waits for the index of words, at most a second for the one of parts, and never for the vectors. The indexes hold each file under a number, another one each time it is put, so that a step that comes late adds nothing; after a scan the index is compared with the chain's files, and what differs is put again. Once a project has an index, it follows the files added, changed and removed by itself, with nobody searching, also after the runtime slept.
- A server part (`server.ts`) on `@statewalker/indexer-sqlite` (FTS5, BM25) in the instance's own SQLite storage (`ServerContext.storage`, its Durable Object's on every host: workerd and Cloudflare natively, CellB on sqlite-wasm, the Node host on node:sqlite), with each document's hash and sections in its kv; the texts stay in the chain. Its tables are the instance's own (no other instance reaches them): indexer-sqlite's `__indexer_manifest` and one `idx_i<n>_*` set per index, never the instance's `kv`. It survives the runtime's sleep with nothing to load, and the instance's purge drops it. An index stored in the form of an earlier version is dropped and made anew. Why SQLite: the one backend of statewalker-search that runs on the three hosts in the storage they already give an instance; DuckDB downloads extensions at start (refused in workerd and offline), PGlite is a large WASM with no Durable Object storage, and the in-memory backends reload a whole index on every wake.
- Search by meaning, where the application ships a model ([below](#search-by-meaning)). Beside a project's index of words there is one of vectors (`@statewalker/indexer-sqlite`'s vector provider) with the same blocks. Its step takes two files at a time and 32 pieces a call, so that a change of the files waits for no more, and goes on after a restart as the chain does. A search never waits for them: a block without its vector is found by its words. The best blocks of both ways make one order (reciprocal rank fusion), and a similarity under 0.25 does not count as found. `status` says how many documents are ready (`meaning`). The index of vectors remembers its model and revision: another one makes the vectors again and leaves the index of words as it is. The setting "Search by meaning" turns it off, and then no vectors are made or searched.
- Search by parts of words, off until the setting "Search by parts of words" turns it on. A third index per project (`@statewalker/indexer-sqlite`'s n-gram provider) finds what is typed inside longer words, letter by letter and whatever its case: "phone" finds "smartphones", "fooBar(" what holds exactly that. A block is found when it holds each of the query's words of 3 to 40 letters; others are not looked for. The index reads at most the first 10,000 blocks that hold the longest of them, and a search looks at 2560 results: in a large project a very common part can miss blocks, so a longer one finds more. These blocks join the same order, and a block found by its words too is said to be found by its words. Its step follows the one of words, and takes every file again after its index was dropped. Turned on, the setting has it take the files already there; turned off, it drops the index. It takes about five times the room of the texts and makes indexing about three times as long, hence off by default.
- The model for other fragments' server parts: the adapter `Meaning` says which model the application ships (`model()`, nothing where there is none) and how close the closest part of a text is to each of some phrases (`closest(phrases, text)`, 0 to 1), whatever the length of the text and without an index. `@statewalker/fragment.search/patterns` has the check of a pattern that `search-pattern` makes. [`org.statewalker.extractions`](../org.statewalker.extractions) chooses the files to read with both.
- The guide (`@statewalker/fragment.search/guide`): `GUIDE` tells an agent how to find something, from what costs little to what costs much, and `GUIDE_TOOLS` names the commands it takes. `org.statewalker.assistant` gives both to every session of an application that has this fragment. The way it tells is the one that finds most for its tokens in [the questions of the chat application](../../apps/chat/README.md#how-well-it-answers).
- Its help page, "Search in the files" (`help.ts`).
- Filtering. A search answers only what its caller may read: the instance checks the hits with `access.check` for the caller's envelope (the agent's too, so agents never get more than their user, nor what a rule hides from agents), reading the index deeper until it has enough visible hits, and the runtime drops a hidden URI again. The texts and snippets are then taken from the chain, only for the files that check let through: a caller who sees a folder and not the project around it searches that folder. A result's `uri` is an address, with `#`, `?` and `%` in a name escaped, and access is asked by it. A folder the caller may not see is nothing to search. Every reply (hits, snippets, texts) also passes the runtime's redaction, as any command's does, and a snippet is only the words of a document the caller may read.
- What a search leaves out. `unread` (`{ under?, folders?, extensions? }`) lists, per project, the files that are not read, with why: they hold no text (`kind`), are documents whose pages hold none, as scanned ones (`scanned`), have their text recognized just now (`recognizing`), are too large (`size`), are locked by a password (`protected`) are of a type or in a state nothing here can read (`unreadable`), or a step failed on them (`failed`, with its `error`), at most 100 with their total, only those the caller may read; dot folders, `node_modules` and `_npm` (the packages copied into a site of notebooks) are not mentioned, and `partial` says that the project has more files, read or left out, than a scan lists. `status` with `unread` (extensions) gives the number alone.
- The view of a search's answer (`resultView(Search)`, drawn by `SearchHits`): the blocks found, each opening its document, wherever a search is run with a target or shown in a chat. `search-pattern` has its own (`SearchLines`): the lines found, file by file.
- The panel of the indexes. The view object `indexes-<user>` (one per member) is opened by `show-indexes` (Settings › Indexes). Its client half (`client/indexes.tsx`, `IndexesPanel`) lists each project's index: its files and sections, how far each kind is, the files it takes and those it left out. Switches, a form and a button run `create-index`, `update-index`, `remove-index` and `reindex` as the member; files outside the projects have an index with no choices of its own. It asks with commands, and again every two seconds while an index is being made: the view's data holds only its texts, as an agent of the member may receive it.
- The search view. The view object `search-<user>` (one per member) is opened by `show`. Its actions run `search` as the member who acts. Its client half (`client/client.tsx`, `SearchPanel`) draws it with `core.ui.view-shadcn` inside `webrun-views-react`'s tree: the query, the folder ("Only in <project>" puts in the project the member works in), and the blocks found as plain rows, each opening its document in its editor (`system.files/open`). "Pattern" turns it to `search-pattern`: the lines a regular expression matches, file by file, with what matches marked, each opening its file at the line (`client/lines.tsx`, at most 200 lines); capital and small letters are the same until "Match case" is on. The document opened marks what was found in it, until the reader moves on ([what each kind of file marks](../../docs/reference/found-text.md)); a file open already stays in the editor chosen for it. With no words typed it shows what a search reads, project by project: the files read, those left out with why, and "Read again", whose end is a notification to who asked (when `system.workbench` is there). A viewer (a member who only reads) searches and sees the blocks found; opening one and reading a project again are not offered to them. The page asks for these lists itself, with `status` and `unread`, as its member: file names left out are never in the view's data, which an agent of the member may receive too.

## Requires

- `@statewalker/fragment.build` (`Step`, `Products`): the application lists that fragment too, or this one fails clearly at start. A fragment that provides a `MarkdownAdapter` for each type of file it shall read beyond plain text (`org.statewalker.markdown`, `.office`, `.pdf`).
- `@statewalker/system.files` (`ProjectFiles`, `ProjectChanges`, `OpenResource`), `@statewalker/system.l10n` (`L10n`), and `Views` and `Projects` from `@statewalker/core.sdk`.
- `@statewalker/indexer-sqlite`, `indexer-fulltext`, `indexer-ngram`, `indexer-vector`, `indexer-model2vec`, `indexer-api` and `@statewalker/db-sqlite-do` for the indexes, in the instance's SQLite storage on every host.
- For the client half: `@statewalker/core.shell.browser` (`useModel`, `runOn`), `@statewalker/core.ui.view-shadcn` and `@statewalker/webrun-views-react`.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import build from "@statewalker/fragment.build";
import { server as buildServer } from "@statewalker/fragment.build/server";
import markdown from "@statewalker/fragment.markdown";
import { server as markdownServer } from "@statewalker/fragment.markdown/server";
import search from "@statewalker/fragment.search";
import { server as searchServer } from "@statewalker/fragment.search/server";
import { Search, Status } from "@statewalker/fragment.search/api";
import files from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import { WriteFile } from "@statewalker/system.files/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

const app = await testApplication([
  l10n,
  workbench,
  withServer(files, filesServer),
  withServer(markdown, markdownServer),
  withServer(build, buildServer),
  withServer(search, searchServer),
], { owner: "alice" });
await app.run(WriteFile, { uri: "resource://notes/guide/.project/manifest.json", text: '{ "name": "guide" }' });
await app.run(WriteFile, { uri: "resource://notes/guide/setup.md", text: "# Setup\n\nInstall the vector index.\n" });
await app.run(Search, { query: "vector index" });
// { results: [{ uri: "resource://notes/guide/setup.md", project: "resource://notes/guide", path: "setup.md", key: "setup", title: "Setup", by: ["words"], snippet: "Setup Install the vector index.", … }] }
await app.run(Status); // { indexes: [{ project: "resource://notes", documents: 0, … }, { project: "resource://notes/guide", documents: 1, blocks: 1, … }] }
```

An application includes it by listing `org.statewalker.search` in its `Application.fragments`. The wiki (`org.statewalker.wiki`) keeps its index here, so an application with the wiki lists this fragment too (`apps/chat`). Its texts in other languages are in the sidecar `org.statewalker.search.l10n`.

### Search by meaning

A search finds texts that say the same in other words, or in another language: "Urlaub beantragen" finds a note on vacation requests. It needs a [model2vec](https://github.com/MinishLab/model2vec) model, a table with one vector for each piece of a word, among the application's [shipped files](../../docs/reference/core.sdk.md#shipped-files). From the application's folder:

```sh
node ../../fragments/org.statewalker.search/scripts/ship-model.ts .
```

It downloads `minishlab/blink-multilingual-64M` (MIT license) at a fixed revision, checks it, and writes 67 MB to `shipped/org.statewalker.search/model/`, which git ignores. `MODEL_DIR=<folder>` takes the model's files from a folder instead. Then build or serve the application. Nothing is downloaded while it runs, and an application without the model searches by words only. The table is cut into files of 64 KB, what is read of it at once, and a long text is embedded in pieces, so that a note or a query of any kind stays well within a Cloudflare Worker's memory.

## Test

- `tests/app-catalog.ts` and `tests/app.ts`: its test application (the fragment, `org.statewalker.build`, `system.files`, `system.l10n`, `system.workbench` and a small reader of Markdown, on the Node host), with alice the owner, bob a viewer and an agent acting for alice.
- `tests/search.test.ts`: a search finds blocks with their lines and snippets; one index per Project; the indexes follow the change stream, also after a sleep with nobody searching, and are kept across it; nothing the caller may not see is answered (viewers, hidden folders, agents); agents refresh the indexes but are refused `force`, and `reindex` counts only what its caller sees; one that is not waited for answers at once; the commands are found by their tags; an empty query is refused by the input schema; a folder no index holds is the declared error `nothing-there`; snippets pass the reply's redaction; the index's tables are the instance's own; a caller who sees a folder of a hidden project searches it; names with `#`, `?` or `%`; a section is found once, with its whole text; an index that differs from its files is repaired.
- `tests/manage.test.ts`: a storage just mounted or moved in the status; a project's index is removed, stays off over a change and a sleep, and is made again; it takes only the files chosen; parts of words and vectors for one project only; a manifest edited by hand, and one that is damaged; who may change it, and who is told which folders it leaves out; an index removed while it is being filled; two projects of one name; a file that a step fails on.
- `tests/find.test.ts`: a search by some of the indexes only; its texts cut to a size; the documents closest to a document, a section or a text, as the caller sees them; the lines a pattern matches, with their numbers in the file, the same with the index of parts of words and without; which words a pattern can't do without.
- `tests/passages.test.ts`: a text cut to a size around what was asked: its lines, a table's header, accents, and how the size is shared among several.
- `tests/meaning.test.ts`, on a tiny model (`tests/model.ts`): a text found by its meaning, by its words or by both; only what the caller may read; the vectors follow the files, go on after a restart and are made again for another revision; the setting; no model, words only; a new project is read ahead of its first search.
- `tests/parts.test.ts`: what is typed found inside longer words, after the whole ones; only what the caller may read; the index follows the files, is made when the setting is turned on and gone when it is off, across a sleep too; a project added leaves the index of the others, one removed and put back is followed again; a text made to be slow is not.
- `tests/views.test.ts`: the Search view searches as its member and opens a result; it finds lines by a pattern, and says why one is refused; a project read again shows while it is, and the view's data never names the files left out.
- `tests/blocks.test.ts`: Markdown split at its headings, text into paragraph chunks, which files are indexable, and the text hash.
- `tests/stored-state.test.ts`: an index stored in the form of an earlier version is made anew; a step that comes late adds nothing, nor one that goes on after its index was dropped.
- `tests/indexes-panel.test.tsx` (jsdom): the panel of the indexes shows each with its kinds, its progress and its files, runs the commands of its switches, form and button, says why one was refused, gives a member who only reads nothing to choose, and asks again until an index is whole.
- `tests/client.test.tsx` (jsdom): `SearchPanel` searches what is typed, draws the blocks found with their place and opens one there, searches by a pattern and draws the lines found with what matches marked, and says when nothing matches, while searching, and why it failed.
- `tests/contract.test.ts`: its id and commands, agents write only a project's choice of index, `contractProblems` is empty, its tokens are plain data, the menu item of `show`. `tests/l10n.test.ts`: the sidecar has every key, and only those.
- `tests/workerd.test.ts` (workerd) and `tests/browser.test.ts` (a browser page, sqlite-wasm): a Project indexed in the instance's SQLite, searched per caller, and kept; on workerd by meaning too.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`org.statewalker.build`](../org.statewalker.build), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.assistant`](../org.statewalker.assistant), [`org.statewalker.chat`](../org.statewalker.chat), [`org.statewalker.collections`](../org.statewalker.collections), [`org.statewalker.extractions`](../org.statewalker.extractions), [`org.statewalker.wiki`](../org.statewalker.wiki), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/notes`](../../apps/notes), [`apps/research`](../../apps/research).
<!-- layer:end -->
