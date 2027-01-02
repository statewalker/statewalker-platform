---
description: "A fragment's optional client half: React components on shadcn/ui that draw parts of its views, DOM components, client adapters and page-only menu items, how the page loads them, and what they must respect (one React, shared styles, right-to-left, branding)."
---

# Client components

A fragment's **client half** (its `client.ts` or `client.tsx`) is the only part of a fragment that
runs in the page. It is optional: most views are drawn entirely from the base A2UI components
([views and A2UI](05-views-and-a2ui.md)), and a fragment whose views are all A2UI needs none. A
client half adds what the base components cannot draw (an editor, a table of runs, a tree),
describes its surfaces' tabs to the page, offers menu items only a page can run, and may provide
adapters on the page's own workspace. Its components draw parts of a view object's surface; the
view object, its data and its actions stay in the app runtime. After this page you can tell when a
fragment needs a client half and write one.

![The clients lane zoomed, top to bottom: the page (startPage, Dockview tabs and zones), the ClientStub holding the surfaces' state, the surfaces drawn by ViewsSurface over web_core, the component registry (A2UI basics, the page's own, the halves'), and two client halves, notes' client.tsx registering NoteEditor and markdown's client.ts defining its editor and contributing the client adapter Outline. The page reaches the view hub over A2UI through the edge; markdown's client adapter runs OutlineOf through the edge; the attach snapshot lists the client halves; the page imports each one from the page's files, one build per application](../diagrams/guide/06-client-half.svg)

*Level 2: zooms into the clients lane of [one fragment in the lanes](01-architecture.md) (level 1).*

The server parts are dimmed: a client half never reaches a server part, nor an adapter of the
runtime. It talks to the runtime only through what the edge offers a client: surfaces, commands
and resources' bytes.

## When a fragment needs a client half

**Status: today.**

| The fragment needs… | Client half? | Example |
| --- | --- | --- |
| text, fields, buttons, lists, images | no: base A2UI components | hello, system.l10n, image |
| a component the basics lack (an editor, a table, a tree) | yes: `renderer.component` (React) or `renderer.define` (DOM) | notes' `NoteEditor`, fsm-process's panels, markdown's editor |
| its tab's title and icon | no: from `viewType({ title, icon })`, sent by the hub with the surface | hello |
| its tab's zone or width | no: from the view's `place` ([views](05-views-and-a2ui.md)); `renderer.surface` for surfaces matched by prefix | fsm-process |
| a menu item that needs a user gesture in the page (a folder picker) | yes: `renderer.pageItems` | system.explorer |
| an adapter on the page's workspace | yes: `contributes(link)` | markdown's `Outline` |

**Status: today.** The hub sends a view type's `title` and `icon` with its surface, and the page
reads them: a fragment whose views are all A2UI, as hello, has no client half.

## Declaring the client half

**Status: today.** The fragment names its client module in `defineFragment`, with the component
types it registers. From `fragments/org.statewalker.notes/src/index.ts`:

```ts
  client: {
    source: "../client/client.tsx",
    components: ["NoteEditor", LINKS_PANEL, LINKS_OF, TAGS_PANEL, MAP_PANEL],
  },
```

React client halves live in `client/client.tsx`, plain DOM ones in `src/client.ts`. The runtime
lists the client halves of its fragments in the snapshot a page gets when it attaches
(`clientModules()`: `fragments/<id>.js`); the page imports each one and calls its `activate`. A
fragment installed from an archive has its client half there
([views of installed fragments](../reference/run-time-loading.md#views-of-installed-fragments)).

## `activate(renderer)`

**Status: today.**

A client module exports up to three functions. From `packages/core.sdk/src/client-half.ts`:

```ts
export interface ClientModule {
  activate?(renderer: ClientRenderer): void;
  contributes?(link: RuntimeLink): Contribution[];
  /** Runs once the page shows its runtime, in the order of the snapshot's client halves (the
   * explorer opens itself). */
  start?(context: ClientContext): void | Promise<void>;
}
```

`activate` gets the page's renderer:

| Method | Registers | Used by |
| --- | --- | --- |
| `component(name, Component)` | a React component of the page's registry; it gets webrun-views-react's `ComponentProps` (`client`, `surfaceId`, `props`, `write`) and draws its view object's data model | notes, fsm-process, chat, wiki, explorer, pdf |
| `define(name, render, props)` | a plain-DOM component: `render(props, context)` returns an element or `{ element, update, dispose }`; `props` are its bindable properties | markdown, system.files (`CodeEditor`) |
| `surface(info)` | a surface's tab: `match`, `title`, `shortTitle`, `icon`, `zone` (`main`, `side`, `aside`, `below`, `settings`), `width`, `group`, `home`, `opposite` | most client halves |
| `pageItems(menu, items)` | menu items only a page can run | system.explorer |
| `thumbnail(mime, draw)` | small pictures of files a browser has no image of | org.statewalker.pdf |

A view places a registered component by its type name, among the base components. Notes' view
puts its editor above the list ([views and A2UI](05-views-and-a2ui.md)):
`{ id: "composer", component: "NoteEditor" }`.

### A React component: notes' `NoteEditor`

From `fragments/org.statewalker.notes/client/client.tsx`:

```tsx
export function NoteEditor({ client, surfaceId }: ComponentProps) {
  const { labels = {}, notes, actions } = useModel(client, surfaceId) as Model;
  // …
  const add = () => {
    const value = editor.current?.view.state.doc.toString() ?? "";
    if (!value.trim()) return;
    void Promise.resolve(askOn(client, surfaceId, "add", { text: value })).then((answer) => {
      // …
    });
  };
  // …
}

export function activate(renderer: ClientRenderer): void {
  renderer.component?.("NoteEditor", NoteEditor);
  // …
}
```

The pattern every React client component follows:

- **read** the view object's data model with `useModel(client, surfaceId)`: its labels come
  translated from the view's `load`, so the component holds no texts of its own;
- **act** with `runOn(client, surfaceId, action, input)`: it runs the view object's action, which
  runs a command as this connection's caller. The component never calls a command or an adapter
  for its view's data;
- **write** a field with `write(prop, value)` when it edits a bound value (a draft).

### A DOM component and a client adapter: markdown

`define` wraps plain DOM in a React component of the registry; the page builds the element once
and calls `update` when a property changes, so an editor keeps its cursor while its text echoes
back. Markdown's editor binds its text with `draftText` (unsent typing wins over another writer).

An editor or a viewer gives the page the outline of what it shows with `context.outline(...)`: its
entries as a tree, the one the cursor is in, and `go(id)`. It calls it again as the text is typed;
the outline stays in the page, and **View > Outline** shows it while that view is the one worked in.
A document that has pages gives them as `pages` of the same outline: their sizes, the one in sight,
`go(page)`, and `draw(page, into)`, which the panel calls when a thumbnail comes in sight. Drawing
returns what undoes it. Keep drawn pages, as a thumbnail is asked for again each time it is scrolled to.
A panel of a fragment that tells of the file worked in finds which one with `useWorkedFile()`.
An editor on `createCodeEditor` (`@statewalker/system.files/code-editor`) passes its `outline`
option along (`{ outline: (o) => context.outline?.(o) }`) and has it from the text's syntax; one of
blocks makes its entries from its headings with `headingEntries`.

It says how to go to a place of its document with `context.places((place) => …)`, once it can: a
`DocumentPlace` names a page, a slide, a time of a recording, rows of a sheet, lines, or a section by its key, and each
editor reads the fields it knows (`headingAt` of `@statewalker/system.files/addresses` finds a
section's heading; `createCodeEditor` has a `places` option for lines). A panel opens a file there
with `openFile(uri, { place })`: a search result, say. The page keeps the place until the document
is ready. A place may have `found`, the words a search found there, which the editor marks until the
reader moves on, without changing the document: `FoundMarks` does it for a text drawn as elements,
and `createCodeEditor` by itself ([what each kind of file marks](../reference/found-text.md)).

It gives its tools the same way, with `context.tools([...])`: each an `EditorTool` with an id, a
label, an icon, a key and what it `run`s, whether it is `enabled` or `pressed`, and the `menu` it is
also in (`edit`, `format`, `run`, ...; `menuOnly` keeps it out of the toolbox, and `statusbar` puts
it in the page's status bar alone). `context: true` puts it in the menu of the text under the
pointer too.

A tool that isn't a button says what it shows with `value` in place of `run`: a `choice` (a
paragraph's style, a zoom), a `number` between `min` and `max` (the page), or a `text` (how many
changes there are), or a `color` as CSS writes it or "none" (a shape's fill), which is a well that
opens the browser's choice of a color (`line: true` draws it as a ring).

```ts
{
  id: "zoom",
  label: "Zoom",
  menu: "view",
  value: { type: "choice", is: "100", choices: [{ id: "100", label: "100%" }], set: (id) => zoomTo(id) },
}
```

The page draws the tools in the toolbox over that view, in its tab. Those without room are in the
toolbox's "…" menu, the buttons of the `view` menu after the others and its choices last; a number
and a text always stay. A choice is a submenu in "…" and in the menus. While the view is the one
worked in, its tools are in the menus too and the page runs their keys. With no document the
editor's own menus are gone, and Undo and Redo are greyed. Whatever a view's own buttons do is among
its tools: a person finds it in the menus. A click in a side panel changes nothing. A key pressed
in a document is never the shortcut of a file selected in the explorer. `createCodeEditor` has a
`tools` option for Save, Undo, Redo, Find, Go to Line and the folds, `more` for an editor's own, and
`acts` for those that run on the editor itself. A React component of the page's tree calls
`useDocument(surfaceId, { tools, outline, goTo })` instead, and puts what no tool can be (a find
bar, a menu made when it opens) in `<ToolControls surfaceId={surfaceId}>`, both from
`@statewalker/core.shell.browser`.

A tool that acts on the paragraph or the shape selected says so with `atSelection: true`, and the
editor tells where that is with `context.selection(place)` (`selection` of `useDocument` and of
`createCodeEditor`), again as it changes. In a text (`kind: "text"`) nothing appears over the words:
the page puts a handle in the margin before the paragraph, and a click on it, or Alt+F10, opens
these tools, clear of the paragraph. Typing, Escape or a click elsewhere closes them. On a canvas
(`kind: "shape"`) they stand beside the shape while it is selected. An editor draws no bar of its
own over a selection.

A tool that stays in the hand (`inHand`: select, draw a rectangle) is not in the toolbox: such tools
stand in a strip at the edge of the document, on a phone in a bar at its foot, one of them `pressed`.
An editor draws no strip of its own.

A person can pull a `group` of tools out of the toolbox or the strip, by dragging one of them or from
the menu of its right button (`Shift+F10`): the group then floats over the document until it is put
back. Where it floats is kept in the browser for each kind of document, and **Reset Layout** puts
all back. An editor does nothing for it, but gives its tools a `group` that makes sense alone.

Two panels beside the documents show more of the one worked in, for every editor:

- **Outline**: the parts of the document, from `context.outline({ entries, active, go })`. An editor
  whose parts lie over one another says `layers: true`, and the panel is called Layers. With `hide`,
  `lock` and `move` each entry has an eye, a lock and arrows.
- **Properties**: the values of what is selected, or of the document itself, from
  `context.properties({ of, fields })` (`of` names what is selected; without it they are the
  document's). The fields are tools with a `value` (a `text` with its `set`
  is a field to type in, a `list` holds tags), or switches (`pressed`). With `add` and `remove` a
  person adds and takes away. An editor that gives none has its tools `atSelection` there.

### What a view keeps

A component may be drawn anew at any time: Back, a phone's tabs, a page loaded again, a second page.
The page keeps where every view is scrolled by itself. What else a person would lose is a part of
the view's state:

- A React component uses `useViewState(surfaceId, "zoom", 1)` in place of `useState`. For a value
  that changes too often to draw, `useInstanceState(surfaceId)` gives the state itself.
- A component of `define` has it as `context.state`: `get(part)` is what was kept,
  `keep(part, read)` says how to read it from now on and returns what stops, `changed()` says there
  is something to store.

The page tells the runtime about a second after a change, and at once when the view loses the focus,
is hidden or closes. The runtime holds it in a view object that only that member's pages see, so each
of them starts a view where it was left. Pages that show the same view do not follow each other: the
state is read as the view is drawn, and the last one told is the one kept.

A state is JSON, at most 60 KiB for a view: beyond, the longest parts stay on the page. It is an
extra: check what `get` returns, as the document may have changed since. Leave out secrets, and the
text itself, which is a field of the view object. A scroller whose component finds its place by
itself, by a line or a page, has the attribute `data-keeps-scroll`. `createCodeEditor` takes
`context.state` as its `state` option, and keeps its selection, its folds and what can be undone.

From `fragments/org.statewalker.markdown/src/client.ts`:

```ts
export function activate(renderer: ClientRenderer): void {
  renderer.define(
    MARKDOWN_EDITOR,
    (props: MarkdownEditorProps, context) => {
      const text = props.text ?? "";
      // …
      const draft = draftText(context, "text", text, (t) => {
        editor.setText(t);
        shown.later(t);
      });
```

`contributes(link)` provides adapters on the **page's** workspace, with the same tokens as the
runtime's, each over the runtime's commands (`proxyCommand`). Markdown's outline in the page runs
the read command `OutlineOf` and memoizes it per resource:

```ts
export function contributes(link: RuntimeLink) {
  const headings = proxyCommand(link, OutlineOf);
  return [
    provide(Outline, {
      level: "resource",
      mime: ["text/markdown"],
      create: (resource) => ({
        headings: () => resource.memo(`${ID}/outline`, () => headings({ uri: resource.uri })),
      }),
    }),
  ];
}
```

Only adapters: a client half contributes no commands, views or menus; those live in the runtime.

### What a client half may reach

`ClientContext` (`packages/core.sdk/src/client-half.ts`) is everything a client half gets from
the page: `run(command, args)` (a command of the runtime, as the page's user), `content`
(resources' bytes by URI, through the runtime's content route) and, optionally, `request(fragment,
path, init)` (the HTTP routes of a server part, its `fetch`) and `narrow(code)` (a link under a
narrowed token). Never an adapter's method: the runtime's edge is closed to them.

## One React, shared modules, prebuilt styles

**Status: today.** The page is `core.shell.browser`'s `startPage`: one React tree, Dockview
for the tabs and zones, the components of `@statewalker/core.ui.view-shadcn` (shadcn/ui). Every client
half renders in that tree, with the page's React. An application is built once
(`devkit.app.node`'s `appBuilder().buildWeb()`, one Rolldown build): the page, one
`fragments/<id>.js` per client half, and what they share (React, core.ui.view-shadcn, CodeMirror) in
`chunks/`, loaded once. One Tailwind build gives `app.css`; the application lists every source
whose utilities it uses. From `apps/template/web/styles.css`:

```css
@import "tailwindcss";
@import "@statewalker/core.shell.browser/styles.css";

@source "../../../fragments/org.statewalker.hello/src";
@source "../../../fragments/system.jobs/src";
@source "../../../fragments/system.jobs/client";
```

So a client half imports `react`, `@statewalker/core.ui.view-shadcn` and
`@statewalker/core.shell.browser` (`useModel`, `runOn`) and bundles none of them.

**Status: today.** An application's build bundles the client halves of its fragments. One installed
while the application runs is built on its own, with the same shared modules and the styles it uses
(`client.css`), which the page applies in its views
([loading fragments at run time](../reference/run-time-loading.md#styles)). Write client halves that
import only the shared modules and use only Tailwind utilities over the shared tokens: they work
either way.

## Right-to-left and branding

**Status: today.**

- **Logical CSS only.** Use `ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`, `text-start`, never `ml-`,
  `pl-`, `left-`, `text-left`. `tests/architecture.test.ts` refuses new physical utilities in our
  client halves. The page sets `dir` from the locale; panel contents follow it.
- **Icons by name.** Use `Icon` from core.ui.view-shadcn: directional icons mirror there, in one place.
  ArrowLeft and ArrowRight swap in trees and lists.
- **No frames in a panel.** The panel is the frame. Draw its parts as `Section`s (a small title with
  its actions, the content, a thin line from the part before) and its items as rows, with no `Card`,
  border or shadow around them, as VS Code and the JetBrains IDEs do. Borders are for what a person
  types in, for buttons, and for what floats: dialogs, menus, info boxes. A view that has a toolbar of
  its own reaches the panel's edges with the class `sw-flush`.
- **No colours of your own.** Use the shadcn tokens (`bg-muted`, `text-muted-foreground`,
  `border`): an application's brand sets them as CSS variables, and the bars have their own values
  of the same names. A fragment cannot contribute a brand.
- **Corners by what they are.** `rounded-control` on what acts as a button, `rounded-row` on a row
  of a list, `rounded-message` on a chat message: an application's style decides how round
  ([styles](../reference/core.shell.browser.md#styles)).
- **No texts of your own.** Labels come from the view's data model, translated in `load`
  (`ctx.t`); a tab title from `renderer.surface` can read the view's own `/title`.

## Examples

- **fsm-process** (`fragments/org.statewalker.fsm-process/client/client.tsx`): many React panels,
  each drawing one view object's whole data model with shadcn tables, sections and dialogs, and
  surfaces matched by id prefix, placed in zones and groups:

  ```tsx
  export function activate(renderer: ClientRenderer): void {
    renderer.component?.(EXPLORER_COMPONENTS.library, ProcessLibrary);
    renderer.component?.(EXPLORER_COMPONENTS.runs, RunList);
    renderer.component?.(EXPLORER_COMPONENTS.run, RunView);
    renderer.component?.(REQUEST_COMPONENT, RequestView);
  ```

  ```tsx
    renderer.surface?.({
      match: (id) => id.startsWith(viewPrefixes.library),
      title: titleOf("Processes"),
      icon: "workflow",
      // the left column, the runs and each run beside it (not `home`: a page's home is one id, and
      // these are one per member)
      zone: "side",
      width: 300,
    });
  ```

- **system.files** (`fragments/system.files/src/client.ts`): `CodeEditor`, CodeMirror as a DOM
  component, the editor every text format falls back to.
- **system.jobs** (`fragments/system.jobs/client`): the Jobs list and a job's detail, each one
  React component that its view places as its only child.

## Demo

```sh
cd apps/notes && node scripts/run.ts serve   # then open http://127.0.0.1:8080/
```

The Notes view mixes base A2UI components (the title, the list, its Copy and Remove buttons) with
the client half's `NoteEditor` (CodeMirror and its Add button). Add a note: the editor runs the
view's `add` action, the command adds the note, and the list reloads in every open tab.
`cd apps/processes && node scripts/run.ts serve` shows fsm-process's panels. The first start
builds the application's web code.

## Reference

| Name | Shape | Declared in | Status |
| --- | --- | --- | --- |
| `client` (in `defineFragment`) | `{ source, components, entries? }` | `packages/core.sdk/src/fragment.ts` | today |
| `ClientModule` | `{ activate?(renderer), contributes?(link), start?(context) }` | `packages/core.sdk/src/client-half.ts` | today |
| `ClientRenderer` | `define(name, render, props)`, `component?(name, Component)`, `surface?(info)`, `pageItems?(menu, items)`, `thumbnail?(mime, draw)` | `packages/core.sdk/src/client-half.ts` | today |
| `SurfaceInfo` | `{ match, title?, shortTitle?, icon?, zone?, width?, group?, home?, embeds?, opposite? }` | `packages/core.sdk/src/client-half.ts` | today |
| `ClientContext` | `run(command, args)`, `content.read/write(uri)`, `request?(fragment, path, init)`, `narrow?(code, params)` | `packages/core.sdk/src/client-half.ts` | today |
| `InstanceContext` | `ClientContext` plus `write(prop, value)`, `action(name, context)`, `outline(outline)`, `tools(tools)`, `state` | `packages/core.sdk/src/client-half.ts` | today |
| `draftText` | `draftText(context, prop, initial, apply)`: `local`, `remote`, `flush` | `packages/core.sdk/src/client-half.ts` | today |
| `proxyCommand` | `proxyCommand(link, Token)`: a command as a typed function | `packages/core.sdk/src/client.ts` | today |
| `useModel`, `runOn` | a view object's data model; run its action | `packages/core.shell.browser` | today |
| `useViewState`, `useInstanceState` | what a view keeps when it is drawn again | `packages/core.shell.browser/src/shell/view-states.ts` | today |
| `pageRegistry` | the page's component registry | `packages/core.shell.browser/src/shell/components.tsx` | today |
| Tab title and icon from `viewType` | no client half for A2UI-only fragments | `packages/core.host/src/runtime-views.ts` | today |
| Shared modules, CSS per fragment | client halves built and installed apart | `packages/devkit.app.node/src/page-modules.ts`, `packages/core.sdk/src/styles.ts` | today |
