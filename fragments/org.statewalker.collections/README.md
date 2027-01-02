# @statewalker/fragment.collections

Collections of documents: the files of one subject, from any project, chosen by paths and masks under a title. A chat or an agent can rest on a collection, and then finds and reads those documents alone; a view shows each document and whether the search has read it, or why not.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.collections/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `make` | New Collection | write | agent, mcp | `not-a-path`, `exists` |
| `list` | Collections | read | agent, mcp |  |
| `get` | Collection | read |  | `not-found`, `not-a-collection` |
| `documents` | Documents of a Collection | read | agent, mcp | `not-found`, `not-a-collection` |
| `change` | Change a Collection | write | agent, mcp | `not-found`, `not-a-collection`, `not-a-path`, `too-many` |
| `remove` | Delete Collection | write |  | `not-found`, `not-a-collection` |
| `restore` | Bring a Deleted Collection Back | write |  | `exists`, `not-a-collection` |
| `own-folder` | Folder of a Collection | write |  | `not-found`, `not-a-collection`, `too-many`, `left-out` |
| `show` | Collections | read |  |  |
| `add-to` | Add to Collection… | write |  |  |

**View types**

`org.statewalker.collections/collections`, `org.statewalker.collections/collection`

**Menu items and keys**

- View: Collections (`show`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `system.files/file-actions` | workspace | any |  |
| `org.statewalker.collections/editor` | resource | ..collection.json | `editor` |
| `system.workbench/help-source` | workspace | any |  |

**Halves**

- Client half (`../client/client.tsx`): the components `CollectionsPanel`, `CollectionPanel`.

**Requires**

`system.l10n/api` (adapter), `runtime/views` (adapter), `system.workbench/api` (adapter)
<!-- provides:end -->

- A collection is a small file, `<name>.collection.json`: `{ "title": "Papers", "files": ["notes/papers", "!notes/papers/drafts"] }`. So it is shared, moved, versioned and protected as any file of a project is. `files` holds up to 100 paths, each `<project>/<path>`: a file, or a folder with all it holds; `*` and `?` stand for letters of a name and `**` for any folders; `!` first leaves out, a folder with all it holds. The project itself is always named. A file with a path that can't be read is no collection at all, so that nothing is added by a mistake.
- `make` (`{ title, files, folder? }`) writes one, into the folder `collections` of the project of its first path unless `folder` says another, and fails `exists` where a file of that name is. `change` (`{ collection, title?, add?, remove? }`) changes its title and its paths. `list` finds them in every project; `get` reads one. `remove` deletes the file, never the documents; its notice offers Undo (`restore`).
- `documents` (`{ collection }`) lists its documents, at most 1000 (`partial` when there are more), as the caller may read them: one they may not read is not named. Dot files, dot folders and `node_modules` are left out, as the search leaves them out. Where the application has `org.statewalker.search`, each has a `state`: `read`, `reading`, `waiting` for its turn, `unread` with its `reason` (it holds no text, is scanned, protected by a password, too large, or its reading failed), or `off`, when the index of its project does not take it.
- `own-folder` (`{ collection }`) answers the folder where a collection keeps documents of its own: beside its file, with its name (`collections/papers` of `collections/papers.collection.json`). It makes the folder when there is none, and adds it to `files` once, unless they take it already; a collection that leaves this folder out is refused as `left-out`. The page asks for it before it adds something.
- An agent is held to a collection by its rights: `withinFiles(token, files)` of `@statewalker/core.sdk/access/tokens` takes a collection's `files` as they are. The chat (`org.statewalker.chat`) does it for a session that rests on one.
- The Collections view (`show`) lists them and makes new ones; a collection's file opens as its documents, with a form that changes what it takes. Files dropped on it, or chosen with Add files, go to its own folder; so do a web page and a pasted text, where the application has `org.statewalker.web-pages`. Both ask with commands, as the page's member: a view's data may reach an agent of the member, and holds only its texts.
- A title is enough for a new one: it then takes its own folder, empty, and its page asks for documents. Where the application has chats, its page starts one on it (**Ask about these documents**), and offers the first questions of its summary.

## Requires

- `@statewalker/system.files` for the files, `@statewalker/system.l10n` (`L10n`) and the runtime's `Views`. `org.statewalker.search` when the application has it: without it the documents have no state. `org.statewalker.web-pages` when the application has it, for web pages and pasted text.
- `@statewalker/core.sdk`; for the client half `@statewalker/core.shell.browser`, `@statewalker/core.ui.view-shadcn`, `@statewalker/webrun-views-react` and `@statewalker/system.explorer/drop-files`, which sends files to a folder.

## Use

```ts
const { uri, files } = await app.run(MakeCollection, {
  title: "My Papers",
  files: ["notes/papers", "!notes/papers/drafts"],
}); // resource://notes/collections/my-papers.collection.json

const { documents } = await app.run(ListDocuments, { collection: uri });
// [{ path: "notes/papers/a.md", state: "read", … }, { path: "notes/papers/b.pdf", state: "unread", reason: "scanned", … }]

// an agent held to them: every command, search and file tool of its token finds nothing else
const agent = withinFiles(asAgent(token, "reader"), files);
```

An application includes it by listing `org.statewalker.collections` in `Application.fragments`, as `apps/chat/application.ts` does.

## Test

- `tests/app.test.ts`, on its own test application: collections made, listed, changed and gone with their file; a collection's own folder; what is refused; documents hidden from a member; the state of each document with the search; an agent held to a collection; the views.
- `tests/contract.test.ts`: the contract; paths however they are written; file names.
- `tests/client.test.tsx`: the client half in jsdom. `tests/l10n.test.ts`: every text in German, French and Russian.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`org.statewalker.search`](../org.statewalker.search), [`org.statewalker.web-pages`](../org.statewalker.web-pages), [`system.explorer`](../system.explorer), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.chat`](../org.statewalker.chat), [`org.statewalker.extractions`](../org.statewalker.extractions), [`org.statewalker.reports`](../org.statewalker.reports), [`org.statewalker.scripts`](../org.statewalker.scripts), [`org.statewalker.summaries`](../org.statewalker.summaries), [`org.statewalker.wiki`](../org.statewalker.wiki), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/research`](../../apps/research).
<!-- layer:end -->
