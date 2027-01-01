---
name: add-view
description: Add a view to a StateWalker platform fragment: viewObject in api.ts, a viewType (title, icon, on, fields, data, load, components, actions) drawn as A2UI components or by a React component of its client half on shadcn/ui (@statewalker/core.ui.view-shadcn through webrun-views-react), shared or one per member, opened by a Show command, reloaded by change tokens. Use when a fragment needs a panel, tab or screen.
---

# Add a view

A **view** is a view object the app runtime keeps and publishes to the page as a surface (A2UI): its `data` (only the runtime writes it), its `fields` (subscribers write them: what is typed), its `actions` (what its buttons run, as the connection's member). Its components say how to draw it. It runs in the runtime half: it reads through adapters and acts through commands, never the server part. The page draws every surface with the workbench (`@statewalker/core.shell.browser`, shadcn/ui and Tailwind), so a fragment brings no UI kit of its own. The guide's pages are `docs/guide/05-views-and-a2ui.md` and `docs/guide/06-client-components.md`; the rules are `docs/guide/10-for-agents.md`.

Two ways to draw it, one contract:

- **A2UI components** (`@statewalker/core.sdk/a2ui`: `column`, `row`, `text`, `field`, `list`, `divider`, `button`, `image`, `act`, `bind`), when a form, a list and buttons say it all. Models: `.claude/skills/create-fragment/template/src/index.ts` (a form and a list with a button per row), `fragments/org.statewalker.hello/src/index.ts`.
- **A React component** of the client half, `client/client.tsx`, built only from `@statewalker/core.ui.view-shadcn` (its exports: `packages/core.ui.view-shadcn/src/index.ts`; Button, Card, Table, Badge, Alert, ScrollArea, Input, …) when a table, cards or richer layout is needed. The view's components are one node, `[{ id: "root", component: "<Name>" }]`. Models: `fragments/org.statewalker.notes` (`client/client.tsx`, its `NoteEditor`), `fragments/org.statewalker.build` (`client/client.tsx`, `tests/client.test.tsx`).

Either way the view object is what an agent, a test and the page read: design its `data`, `fields` and `actions` first.

## Steps

1. **Name it** in `src/api.ts`: its object and type, and a Show command token. From the template:

   ```ts
   export const ShowBookmarks = command("show", {
     title: "Bookmarks",
     access: "read",
     output: s.object({ surfaceId: s.string() }),
   });
   // …
   export const BookmarksView = viewObject("bookmarks");
   ```

   `viewObject("bookmarks")` gives `{ id: "bookmarks", type: "<ID>/bookmarks" }`: one object every connection shares (hello's, the template's). A view of a member's own data, or of what the member may read, is **per member**: its id per member, built in `api.ts` from `BookmarksView.type`:

   ```ts
   export const BOOKS_VIEW_PREFIX = "books-";
   export const booksView = (user: string) =>
     `${BOOKS_VIEW_PREFIX}${user.toLowerCase().replace(/[^a-z0-9-]+/g, "-")}`;
   ```

   Done when the object (or the id function), the type and the Show token are in `api.ts`.

2. **Red.** In `tests/app.test.ts`, open it through Show on a `Subscriber` ([TESTING.md](../create-fragment/TESTING.md)): its title, labels and data arrive, a field written and an action run change them, a change made by another caller (a command run elsewhere) shows in it, and for a member's view another member's connection does not get it. Done when the test fails on the missing command.

3. **Open it** with the Show command in `src/index.ts`; its menu item goes with it (`add-command`, step 4). From the template:

   ```ts
   command(
     ShowBookmarks,
     async (ctx) => ({ surfaceId: await ctx.get(Views).open(BookmarksView) }),
     { menu: { menu: "view", icon: "link" } },
   ),
   ```

   Its token's `tags` say what the view is for: exactly one of `files`, `notes`, `assistant`, `development`, `sharing`, `activity`, then words of its subject (`tags: ["notes", "bookmarks"]`). They choose its group in the View menu and its place in the page; no `group` is needed.

   A member's view: `open({ id: booksView(user), type: BookmarksView.type, params: { user } })`, `user` the caller's (`ctx.caller ? (ctx.runtime.principal().user ?? "") : ""`); the view hub serves a view with `params.user` to that member alone. `Views` (`@statewalker/core.sdk`) goes in `requires`.

4. **Describe it** in `contributes` with `viewType({...})`. From the template:

   ```ts
   viewType({
     type: BookmarksView.type,
     title: "Bookmarks",
     icon: "link",
     on: [BookmarksChanged],
     fields: ["url", "name"],
     data: ["labels", "items", "status"],
     async load(object, ctx) {
       object.data.labels = {
         url: await ctx.t("view.url", "Address"),
         // …
       };
       object.data.items = (await ctx.get(Bookmarks).list()).items;
       // …
     },
   ```

   - `title` and `icon` name the view's tab (`/title` in its data model, translated as `views.<local name>`). An icon is a name of the table `ICONS` in `packages/core.ui.view-shadcn/src/internal/components/icon.tsx` (`list`, `link`, `library`, `book-open`, `search`, `info`, …).
   - `on`: the change tokens that reload every open object of the type. The server part emits them (`add-server-part`, step 3), so no command reloads a view by hand.
   - `load(object, ctx)` acts as the runtime (one object serves every connection): set `labels` (`ctx.t("view.<key>", "English")`) and the data read through adapters (`ctx.get(Adapter)`). Data of a member's own (per-member view): read it in `load` for `object.params.user`. Data derived from resources the member may or may not read: fill it in Show and in every action, through commands (they act as the member), and set only the labels in `load`, as `fragments/org.statewalker.build/src/views.ts` does.
   - `fields` and `data` are one model: a field and a data key never share a name (a field `title` beside `data.title` shows the view's title in the form). Name fields for what is typed (`url`, `name`, `text`).
   - In a `list`'s row template, a binding without `/` is the row's (`bind("url")`), one with `/` the view's (`bind("/labels/remove")`); a row's button passes its row in the action's input: `...act("item.remove", bind("/labels/remove"), "remove", { url: bind("url") })`, read as `input.url`.
   - `actions.<name>({ object, input, ctx })` act as the connection's member: run the fragment's commands through `ctx`, never the server part, and show a refusal. From the template:

     ```ts
     async remove({ object, input, ctx }) {
       const r = await ctx.command(RemoveBookmark).settle({ url: String(input.url) });
       object.data.status = "value" in r ? "" : r.error.message;
     },
     ```

   Done when step 2's test passes.

5. **A client half**, only for a React component (the hub sends a view type's title and icon with its surface, so an all-A2UI fragment has none, as hello). `client/client.tsx` exports `activate(renderer)`:

   ```ts
   export function activate(renderer: ClientRenderer): void {
     renderer.component?.(BOOKS_PANEL, BooksPanel); // only with a React component
     renderer.surface?.({
       match: (id) => id.startsWith(BOOKS_VIEW_PREFIX),
       title: (_id, model) => String((model as { title?: string } | undefined)?.title ?? "Books"),
       icon: "library",
     });
   }
   ```

   A React component reads the model with `useModel(client, surfaceId)` and runs an action with `runOn(client, surfaceId, "<action>", input)` (both from `@statewalker/core.shell.browser`); its texts are the model's `labels`. In `defineFragment`, `client: { source: "../client/client.tsx", components: [BOOKS_PANEL] }`; the package gets a `./client` entry and depends on `@statewalker/core.shell.browser`, `@statewalker/core.ui.view-shadcn` and `@statewalker/webrun-views-react`, with React, jsdom and `@testing-library/react` for tests, as `fragments/org.statewalker.build/package.json` has them. Test it in `tests/client.test.tsx` under `// @vitest-environment jsdom` with webrun-views' `ClientStub`, as build's does. Done when the client test passes.

6. **Texts.** Every label key into the sidecar (`create-fragment`, step 6). Done when the fragment's `tests/l10n.test.ts` passes.

The page shows the view once an application runs the fragment: its `layout` opens it at start (`compose-app`), its screenshots come from `run-on-hosts`.
