# @statewalker/system.help

The help of an application: one Help window with the pages its fragments contribute, in the interface language. It has the contents by group, a vocabulary, a search that knows synonyms, the pages related to each page, and the page about the view in front (F1).

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`system.help/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `show` | Help | read |  | `no-topic` |
| `find` | Help: Find a Page | read | agent, mcp |  |
| `read` | Help: Read a Page | read | agent, mcp | `no-topic` |
| `show-view` | Help on This View | read |  |  |

**View types**

`system.help/view`

**Menu items and keys**

- Help: Help (`show`); Help on This View (`show-view`, key `F1`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `system.help/index` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |

**Halves**

- Server part (its fragment instance): `find`, `put`.
- Client half (`../client/client.tsx`): the components `HelpPanel`.

**Requires**

`system.l10n/api` (adapter), `runtime/settings` (adapter), `runtime/views` (adapter)
<!-- provides:end -->

- **`find` and `read`** give the same help to an agent, or to a program over MCP: the topics that hold some words, and one topic's text. `show` can stand in a chat, opened at the topic that was read.

- `show` (`{ topic?, query? }`) opens the window on a page, on the contents or on a search; the window moves by this command too, so a member who may only read can use it; `show-view` (`{ view? }`, the F1 key) on the page whose `views` name the type of that view, else, for a file's editor or viewer, on the page that names `ANY_EDITOR`, else on the contents. On the Help window itself it changes nothing. The page passes the view in front (`page: "view"` of a menu item).
- The pages are not kept here: `gather` asks every `HelpSource` of the workspace (`@statewalker/system.workbench/api`) each time, so a fragment's pages come and go with it. A text with no translation shows in English. A source that fails is left out and logged.
- The window is a view per member (`help-<user>`). It floats, so the work it is about stays in use, and a tab's menu docks it. Its client half (`client/client.tsx`, `HelpPanel`) draws the Markdown escaped; only `[text](help:<page>)` makes a link.
- A page lists the commands it explains with their menu and key, as the menus have them: a command in no menu of this application is left out.
- The search. The server part keeps a full-text index per language (`@statewalker/indexer-sqlite`, FTS5) in the instance's own storage, named by a hash of the pages, and built again when they change. A match in a title or a keyword counts more than one in the text, the last word may be unfinished, and a term of the vocabulary named by a synonym is searched under all its names.
- Related pages are those a page names (`related`), then those that share the words of its title and keywords. There is no search by meaning yet; it would join in `HelpIndex.related`.

## Requires

- `@statewalker/system.workbench` (`HelpSource`), `@statewalker/system.l10n` (`L10n`), `Views` and `Settings` from `@statewalker/core.sdk`.
- `@statewalker/indexer-sqlite`, `indexer-fulltext`, `indexer-api` and `@statewalker/db-sqlite-do` for the index.
- For the client half: `@statewalker/core.shell.browser` (`useModel`), `@statewalker/core.ui.view-shadcn` and `@statewalker/webrun-views-react`.

## Use

A fragment adds to the help with no dependency on this one:

```ts
import { defineFragment, provide } from "@statewalker/core.sdk";
import { HelpSource } from "@statewalker/system.workbench/api";

export default defineFragment({
  id: "org.example.garden",
  contributes: [
    provide(HelpSource, {
      level: "workspace",
      create: () => ({
        help: () => ({
          groups: [{ id: "garden", title: "Garden", order: 40 }],
          topics: [
            {
              id: "beds",
              group: "garden",
              title: "Beds",
              text: "A bed holds **plants**. See [watering](help:water).",
              keywords: ["plot"],
              views: ["org.example.garden/beds"],
              commands: ["org.example.garden/new-bed"],
            },
            { id: "water", group: "garden", title: "Watering", text: "Water in the morning." },
          ],
          terms: [
            { id: "plant", term: "Plant", definition: "What grows in a bed.", synonyms: ["flower"] },
          ],
        }),
      }),
    }),
  ],
});
```

Its sidecar translates them: `help.groups.garden`, `help.beds.title`, `help.beds.text`, `help.beds.keywords` (separated by commas), `help.terms.plant.term`, `help.terms.plant.definition`, `help.terms.plant.synonyms`.

An application shows the help by listing `system.help` in its `Application.fragments` and pairing the server part in its catalog: `withServer(help, helpServer)`, from `@statewalker/system.help` and `@statewalker/system.help/server`.

## Test

- `tests/app.ts`: its test application, with a fragment that adds pages, its French sidecar, and one whose source fails.
- `tests/help.test.ts`: the contents, links, related pages and commands; a search by text, unfinished word, keyword and synonym; the interface language with English as fallback; the page of the view in front; pages that go with their fragment.
- `tests/vocabulary.test.ts`: which terms a query names; plain text and summaries.
- `tests/client.test.tsx` (jsdom): `HelpPanel` draws the contents, a page and what was found, goes back, and escapes a page's text.
- `tests/contract.test.ts`: its id, its commands, its sidecar's keys.
- The repository's `tests/help.test.ts` checks every fragment's pages: the groups, views, commands and pages they name exist, and each is translated in every language of its fragment.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Core fragments**, layer 5 of 7: the fragments every application runs: files, explorer, workbench, languages, S3, peers.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.developer`](../org.statewalker.developer), [`apps/assistant`](../../apps/assistant), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/file-sync`](../../apps/file-sync), [`apps/files`](../../apps/files), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/notes`](../../apps/notes), [`apps/peershare`](../../apps/peershare), [`apps/processes`](../../apps/processes), [`apps/research`](../../apps/research), [`apps/sandbox`](../../apps/sandbox), [`apps/template`](../../apps/template).
<!-- layer:end -->
