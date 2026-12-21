---
name: add-view
description: Add a view to a StateWalker platform fragment: a view object (its data, fields and actions), drawn as A2UI components or by a React component of its client half on shadcn/ui (@statewalker/ui.view.shadcn through webrun-views-react), one per member, opened by a Show command. Use when a fragment needs a panel, tab or screen.
---

# Add a view

A **view** is a view object the app runtime keeps and publishes to the page as a surface: its `data` (only the runtime writes it), its `fields` (subscribers write them: what is typed), its `actions` (what its buttons run, as the connection's member). Its components say how to draw it. The page draws every surface with the workbench (`@statewalker/core.workbench.view-shadcn`, shadcn/ui and Tailwind), so a fragment brings no UI kit of its own.

Two ways to draw it, one contract:

- **A2UI components** in `src/views.ts` (`@statewalker/core.kernel/a2ui`: `column`, `row`, `text`, `field`, `list`, `divider`, `button`, `image`, `act`, `bind`), when a form, a list and buttons say it all. Models: `fragments/org.statewalker.todos/src/index.ts` (its view type), `org.statewalker.assistant/src/views.ts` (one per member).
- **A React component** of the client half, `client/client.tsx`, built only from `@statewalker/ui.view.shadcn` (its exports: `packages-react/ui.view.shadcn/src/index.ts`; Button, Card, Table, Badge, Alert, ScrollArea, Input, …) when a table, cards or richer layout is needed. The view's components are one node, `[{ id: "root", component: "<Name>" }]`. Models: `fragments/org.statewalker.build` (`client/client.tsx`, `src/views.ts`, `tests/client.test.tsx`), `org.statewalker.search`.

Either way the view object is what an agent, a test and the page read: design its `data`, `fields` and `actions` first.

## Steps

1. **Name it** in `src/api.ts`: its type `${ID}/<name>`, a Show command token (`access: "read"`), and for a member's view its id per member:

   ```ts
   export const BOOKS_TYPE = `${ID}/books`;
   export const BOOKS_VIEW_PREFIX = "books-";
   export const booksView = (user: string) =>
     `${BOOKS_VIEW_PREFIX}${user.toLowerCase().replace(/[^a-z0-9-]+/g, "-")}`;
   export const ShowBooks = commandToken<Record<string, never>, { surfaceId: string }>(`${ID}/show`, { access: "read" });
   ```

   A view everyone shares (hello's, todos') has one fixed id instead. A view of a member's own data, or of what the member may read, is **per member**. Done when the type, the id and the Show token are in `api.ts`.

2. **Red.** In `tests/app.test.ts`, open it through Show on a `Subscriber` ([TESTING.md](../create-fragment/TESTING.md)): its labels and data arrive, a field written and an action run change them, a change by another caller (an agent's command) shows in it, and another member's connection does not get it. Done when the test fails on the missing command.

3. **Open it per member** in `commands.ts`:

   ```ts
   const whose = (scope: CommandScope) => (scope.caller ? (scope.runtime.principal().user ?? "") : "");
   command(ShowBooks, async (scope) => {
     const user = whose(scope);
     const surfaceId = await scope.workspace.require(Views).open({ id: booksView(user), type: BOOKS_TYPE, params: { user } });
     return { surfaceId };
   }, "Books"),
   ```

   The runtime's view hub serves a view with `params.user` to that member alone. Add its menu item (`add-command`, step 4).

4. **Describe it** in `src/views.ts` with `viewType({ type, fields, data, load, components, actions })`:
   - `load(object, scope)` runs as the runtime: set `labels` and `title` (translated, `t("view.<key>", "English")`), and the data. Data the fragment keeps per member: read it in `load` for `object.params.user` (`f.server.<method>(user)`, as the assistant's Chat view). Data derived from resources the member may or may not read: fill it as the member instead, in Show and in every action, through commands run with `scope.runtime.run` (as `fragments/org.statewalker.build/src/views.ts` does), and set only the labels in `load`.
   - `fields` and `data` are one model: a field and a data key never share a name (a field `title` beside `data.title` shows the view's title in the form). Name fields for what is typed (`name`, `url`, `text`).
   - In a `list`'s row template, a binding without `/` is the row's (`bind("url")`), one with `/` the view's (`bind("/labels/remove")`); a row's button passes its row in the action's context: `...act("row.remove", bind("/labels/remove"), "remove", { url: bind("url") })`, read as `input.url` (as `fragments/org.statewalker.notes/src/views.ts` does).
   - `actions.<name>({ object, input, scope })` run as the connection's member: call the fragment's commands with `scope.runtime.run(Token, args)`, never the server half directly; catch a refusal into `object.data.status`.
   - After a command changes what an open view shows, the command refreshes it: `Views.reload(id)` (when `load` reads the data) or `Views.update(id, data)` with data read as that caller.

   Done when step 2's test passes.

5. **The client half** (`src/client.ts`, or `client/client.tsx` with React) exports `activate(renderer)`:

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

   An icon is a name of the table `ICONS` in `packages-react/ui.view.shadcn/src/internal/components/icon.tsx` (`list`, `link`, `library`, `book-open`, `search`, …); a name outside it draws a plain file icon.

   A React component reads the model with `useModel(client, surfaceId)` and runs an action with `runOn(client, surfaceId, "<action>", input)` (both from `@statewalker/core.workbench.view-shadcn`); its texts are the model's `labels`. In `defineFragment`, `client: { source: "../client/client.tsx", components: [BOOKS_PANEL] }`; the package then depends on `@statewalker/core.workbench.view-shadcn`, `@statewalker/ui.view.shadcn` and `@statewalker/webrun-views-react`, with React, jsdom and `@testing-library/react` for tests, as `fragments/org.statewalker.build/package.json` has them. Test it in `tests/client.test.tsx` under `// @vitest-environment jsdom` with webrun-views' `ClientStub`, as build's does. Done when the client test passes.

6. **Texts.** Every label key into the sidecar (`create-fragment`, step 6). Done when the fragment's `tests/l10n.test.ts` passes.

The page shows the view once an application runs the fragment: its `layout` opens it at start (`compose-app`), its screenshots come from `run-on-hosts`.
