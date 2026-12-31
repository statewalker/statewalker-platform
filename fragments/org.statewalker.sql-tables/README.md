# @statewalker/fragment.bookmarks

A list of bookmarks that people, agents and MCP clients add, list and remove, with a view that
shows them. The bookmarks live in the fragment's server part, so they survive the app runtime's
sleep.

## Provides

<!-- provides:begin (pnpm run docs) -->
<!-- provides:end -->

- `add` (`{ url, title }`) answers every bookmark; an address already bookmarked fails with the
  declared error `exists`. `list` answers them; `remove` (`{ url }`) fails with `not-found` for an
  unknown address. All three are agents' and MCP's tools; `show` (the view) is not.
- The view `bookmarks` (one per runtime) adds the bookmark typed and removes one from its row. It
  reloads on `bookmarks-changed`, whoever changed the list.

## Requires

- `@statewalker/system.l10n` (`L10n`) for its texts, and the runtime's `Views` for its view.

## Use

```ts
const bookmarks = await fragmentPackage(new URL("..", import.meta.url));
const app = await testApplication([l10n, bookmarks], { owner: "alice" });
await app.run(AddBookmark, { url: "https://example.org/ada", title: "Ada" });
await app.run(ListBookmarks); // { items: [{ url: "https://example.org/ada", title: "Ada" }] }
```

## Test

- `tests/contract.test.ts`: the id is `api.ID`, every command is under it, agents get `add`,
  `list` and `remove`; every command has a title, an output and descriptions; the tokens are plain
  data; the package pairs the runtime half with its server part.
- `tests/app.test.ts` (Node, its own test application): add and list across a sleep; a refused
  address or title; each declared error; the view adds, reloads on a change made elsewhere and
  removes; agents' tools; a stranger refused.

## Layer

<!-- layer:begin (pnpm run docs) -->
<!-- layer:end -->
