---
description: "How a fragment's views work: view types and view objects in the app runtime, the view hub serving each open object as an A2UI surface to every connection, fields written back, actions running commands as the connection's caller, and typed changes reloading open views."
---

# Views and A2UI

A fragment's UI state lives in the app runtime, not in the page. The fragment declares **view
types** in its runtime half (`viewType(...)`); the runtime's **view hub** keeps every open **view
object** of those types and serves each one as an A2UI 1.0 **surface** to every connection that may
see it: two tabs of a page, an AI agent. A client sends back field writes and **actions**; an action
runs a command as that connection's caller, and the hub sends every connection what changed. After
this page you can declare a view, open it with a command, bind its fields, run commands from its
buttons, and have it reload when its data changes, without writing any code for the page.

![The views column zoomed: three clients, two tabs and an AI agent, reach the view hub over A2UI through the edge; the hub serves the view object hello, made of the view type Hello found in the registry; ShowHello opens it with Views.open; an action runs the Greet command; load reaches the Greeter adapter as the runtime; the adapter announces GreetingsChanged; below, the three kinds of view object: shared, per member, per connection](../diagrams/guide/05-views.svg)

*Level 2: zooms into the views column of the app runtime lane of [one fragment in the lanes](01-architecture.md) (level 1).*

The server part and the host services are dimmed: a view never reaches them except through an
adapter ([adapters](03-adapters.md)). The view's code runs in the runtime half; the page only draws.

## A view type

**Status: today.**

Hello's view, from `fragments/org.statewalker.hello/src/index.ts`:

```ts
    viewType({
      type: Hello.type,
      title: "Hello",
      icon: "info",
      on: [GreetingsChanged],
      // the job of a greeting later, shown under the form by the jobs' own view
      slots: { job: {} },
      fields: ["name"],
      data: ["labels", "message", "count"],
      async load(object, ctx) {
        const { count } = await ctx.get(Greeter).greetings();
        object.data.labels = {
          name: await ctx.t("view.name", "Your name"),
          greet: await ctx.t("view.greet", "Greet"),
          later: await ctx.t("view.later", "Greet later"),
        };
        object.data.count = await ctx.t("view.count", "Greetings so far: {count}", { count });
        object.data.message ??= "";
        object.fields.name ??= "";
      },
      components: () => [
        column("root", ["title", "form", "message", "count", "job"]),
        text("title", bind("/title"), "h4"),
        row("form", ["name", "greet", "later"], { align: "end" }),
        field("name", bind("/labels/name"), bind("/name")),
        ...act("greet", bind("/labels/greet"), "greet", {}, "primary"),
        ...act("later", bind("/labels/later"), "greetLater"),
        text("message", bind("/message")),
        text("count", bind("/count"), "caption"),
        slot("job", "job"),
      ],
      actions: {
        /** Greets the name in the field; a refused name shows why. */
        async greet({ object, ctx }) {
          const name = String(object.fields.name).trim();
          if (!name) {
            object.data.message = await ctx.t("view.ask", "Type your name.");
            return;
          }
          const r = await ctx.command(Greet).settle({ name });
          object.data.message = "value" in r ? r.value.message : r.error.message;
        },
        // …
      },
    }),
```

What each key does:

- **`type`**: the view type's name, `<fragment id>/<local key>`. `Hello` comes from the contract:
  `viewObject("hello")` in `api.ts` gives `{ id: "hello", type: "org.statewalker.hello/hello" }`.
  A second fragment taking the same type name is refused.
- **`title`** and **`icon`**: the tab's title in English and its icon. The title is translated as
  `views.<local name>` (`views.hello`) and put in the object's data as `/title`. See
  "Title and icon" below.
- **`on`**: the change tokens that reload every open object of this type (see "Changes reload
  views").
- **`fields`**: keys subscribers write, two-way bound (here `name`, the text box). **`data`**: keys
  only the app writes. A key in neither is not sent.
- **`load(object, ctx)`**: fills `object.data` and the fields' first values, through adapters
  (`ctx.get(Token)`), in the interface language (`ctx.t`).
- **`components`**: the surface, as A2UI components built by `@statewalker/core.sdk/a2ui`.
- **`actions`**: named handlers a client runs by name. Every object also has `close`. Hello's
  `greet` runs the command `Greet` with `ctx.command(Greet).settle(args)`, which answers the result
  or the declared error as data ([commands](04-commands.md)); `ctx.runtime.run(Token, args)`
  throws it instead.

Two more keys exist for editors: `watches(object, uri)` (reload when that resource is written) and
`autosave` (the action a pause in typing runs). See "Editors" below.

### Who `load` and actions act as

**Status: today.**

- **`load` acts as the runtime.** One view object serves every connection, so its load has no
  caller. core.sdk strips the caller from the scope before it calls `load`, from
  `packages/core.sdk/src/fragment.ts`:

  ```ts
          async load(object: ViewObject, scope: CommandScope) {
            const ctx = ctxOf(unasked(scope));
            if (title) object.data.title = await ctx.t(`views.${local}`, title);
            await load?.(object, ctx);
          },
  ```

- **An action acts as the connection that sent it.** The hub runs it with that connection's token
  (`withCaller`), so the `Greet` it runs is checked against that member's access, and a
  greeting later becomes that member's job. A member who only reads (`read` access) gets the
  surface read-only: their writes and actions are refused.

Keep `load` to what every viewer may see. Data one member alone may see belongs in a view opened
for that member (next section).

## View objects and the view hub

**Status: today.** The hub is `core.host`'s `RuntimeViews`
(`packages/core.host/src/runtime-views.ts`), built on webrun-views' declarative views.

A view object is one open view's state: its `id` (which is also its surface id), its `type`, its
`params`, its `data` and its `fields`. The hub keeps every open object, loads it through its type,
and serves it to each connection with webrun-views' `serve`. Fragments reach the hub through the
`Views` adapter, from `packages/core.sdk/src/runtime-api.ts`:

```ts
export interface ViewsApi {
  /** Publishes the object (loading it), or finds it open; returns its id (= its surface id).
  // …
  open(ref: ViewRef, at?: CallPlace): Promise<string>;
  // …
  reload(id: string): Promise<void>;
  close(id: string): void;
  /** The ids of the open objects. */
  list(): Promise<string[]>;
```

The `ViewRef` an object is opened with decides who sees it:

| Kind | Opened as | Seen by | Example |
| --- | --- | --- | --- |
| Shared | `{ id, type }` | every connection of the runtime | hello, notes |
| Per member | `params.user` set | that member's connections only; the others are never sent it, and their writes and actions are refused | fsm-process, chat, wiki |
| Per connection | `ViewRef.of` and `client` (`connectionViewId(of, client)`) | the one connection, gone when it ends | the explorer's window of rows |

The hub saves the open objects' refs and fields in the runtime's storage, so after the runtime
sleeps and wakes, every open view comes back, a draft included.

### The Show command and `Views.open`

**Status: today.**

A view is opened by a command, so a menu item, an agent or a program can open it. From
`fragments/org.statewalker.hello/src/index.ts`:

```ts
    command(ShowHello, async (ctx) => ({ surfaceId: await ctx.get(Views).open(Hello) }), {
      menu: { menu: "view", order: 4, icon: "info" },
    }),
```

`open` publishes the object (running its `load`) or finds it open, and answers its id. Every
connection that may see it gets its surface at once; the page opens a tab for it. Closing the tab
runs the object's `close` action for every connection.

## Surfaces: the A2UI messages

**Status: today.** The wire is webrun-views' "statewalker A2UI profile": A2UI 1.0 messages, plus
one `hello` frame, with the profile riding in A2UI's own extension points
(`createSurface.metadata.extensions.sw_views`).

![One A2UI surface step by step: 1 hello; 2 createSurface, updateComponents, updateDataModel at the root; 3 setData of the field /name, echoed to tab 2; 4 the action greet; 5 it runs the Greet command as tab 1's caller; 6 the command gets Greeter; 7 Greeter calls the server part over RPC; 8 the server part emits GreetingsChanged, republished to the views that declare it; 9 the hub reloads the object and sends the new message and count to every connection](../diagrams/guide/05-a2ui-exchange.svg)

*Level 2: zooms into the clients lane and the views column of [one fragment in the lanes](01-architecture.md) (level 1); one surface as numbered steps.*

The steps, as numbered:

1. A connection sends **`hello { clientId, knownSurfaces }`**. A reconnecting page names the
   surfaces it holds, and they are resumed rather than sent again.
2. For each object the connection may see, the hub sends **`createSurface`** (with the profile:
   which data paths the client may write, and their policies), **`updateComponents`** (the
   components) and **`updateDataModel "/"`** (the whole data model).
3. Typing in the name field sends **`callAgentFunction setData { path: "/name", value }`**. The hub
   answers the writer (`agentFunctionResponse`) and sends **`updateDataModel /name`** to every
   other connection.
4. Pressing Greet sends **`action { name: "greet", context }`**.
5. The hub runs the object's `greet` action as that connection's caller; it runs the `Greet`
   command.
6. The command gets its adapter, `ctx.get(Greeter)`.
7. The adapter calls the server part over RPC as the caller
   ([runtime and server over RPC](07-runtime-and-server-rpc.md)).
8. The server part announces `GreetingsChanged`; the runtime half republishes it.
9. The hub reloads the object and sends **`updateDataModel`** for each value that changed, then the
   object's version at `/meta/version`, to every connection. The runner alone also gets the
   action's outcome at `/meta/actions/greet` (`running`, `done` or `failed`) and an
   `agentFunctionResponse`.

If you know A2UI 0.8, its messages map onto 1.0's like this:

| A2UI 0.8 | A2UI 1.0, as the hub sends it |
| --- | --- |
| `beginRendering` | `createSurface` |
| `surfaceUpdate` | `updateComponents` |
| `dataModelUpdate` | `updateDataModel` |
| `deleteSurface` | `deleteSurface` |
| `userAction` | `action` (and `callAgentFunction setData` for a field write) |

A2UI is pinned at 1.0. Surfaces are untrusted input to the page: it renders only registered components, with
`@a2ui/web_core`'s strict validation, never script or raw HTML.

### Components

**Status: today.** The builders are `packages/core.sdk/src/a2ui-messages.ts`, a thin layer over
webrun-views' `ui`:

| Builder | Draws |
| --- | --- |
| `column(id, children)`, `row(id, children)` | a column, a row of the named children |
| `text(id, value, variant)` | text; `"h1"`…`"h5"` give the page's `Heading` |
| `field(id, label, value)` | a `TextField`; bind `value` to a field to make it two-way |
| `list(id, componentId, path)` | one `componentId` per item of the array at `path` |
| `act(id, label, action, context)` | a button that runs an action of this object |
| `button(id, label, Token, context)` | a button that runs a command; `context` is type-checked against its arguments |
| `image(id, url)`, `divider(id)` | an image, a divider |
| `chart(id, spec)` | a chart of rows, with their table ([a chart](#a-chart)) |
| `slot(id, name)` | what other calls showed in this view ([a view in another view](#a-view-in-another-view)) |
| `bind(path)` | a binding: `{ "@path": "/pointer" }`, relative inside a list's template |

A component may also be written by hand, `{ id, component: "<type>", ...props }`, to place a
component a client half registers ([client components](06-client-components.md)). Dotted ids
(`head.title`) are fine: the hub turns them into the identifiers `web_core` takes (`head_title`).

The catalog the surfaces name is webrun-views' (`https://statewalker.dev/a2ui/views/v1/catalog.json`):
ten basic types (`Text`, `Column`, `Row`, `Card`, `Button`, `TextField`, `ChoicePicker`,
`CheckBox`, `Divider`, `Image`), the page's own (`Heading`, `Workbench`, `WorkbenchDialog`,
`Toolbar`, `SettingsDialog`), and those client halves add.

**Status: planned.** A catalog component will be defined once, with
`defineComponent({ name, props, events, render })`: a light, static definition that loads its view
lazily. Today a client half registers a component by name with `renderer.component` or
`renderer.define`.

## Fields: two-way binding, drafts and races

**Status: today** (webrun-views).

A key in `fields` is written by subscribers: the `TextField` bound to `/name` writes each change
back as `setData`, and every other connection sees it. Each field has a write policy:

- **`draft`** (the default): last writer wins, and only the kind of value is checked while it is
  being typed. Hello's name is a draft.
- **a text several people write in place** (an editor's document): name the field in the view type's
  `texts` too. A write made over a text that someone else changed since is refused `stale`, and
  `draftText` of `@statewalker/core.sdk/client` puts both changes together and writes again.
- **`versioned`**: the first write against a version wins. A write names the object version it saw
  (`base`) and is refused `stale` when someone else changed a versioned field since.
- **`continuous`**: one value written whole (a map's centre and zoom), checked against its full
  schema; the client keeps one write in flight and coalesces the rest.

A refused write is answered to its writer only, with its reason: `stale`, `invalid`,
`not-writable`, `gone`, `disabled`, `unhandled`, `too-large`. An AI agent learns the same way that
it lost.

### Editors

An editor is a view object per resource: its text is a draft field, `watches` reloads it when the
file is written from anywhere, and `autosave` saves after a pause. From
`fragments/org.statewalker.markdown/src/views.ts`:

```ts
  viewType({
    type: EDITOR,
    fields: ["text"],
    data: ["uri", "title", "status", "labels", "options", "locked"],
    // …
    watches: watchesOwn,
    autosave: "save",
```

Three races are closed, each with a test:

- **typing not yet sent wins**: the client's `draftText` (in `@statewalker/core.sdk/client`)
  sends it at once and drops another writer's text;
- **an app write is compare-and-set**: a reload or an action writes a key only if its value is
  still the one it started from;
- **a file changed under unsaved typing**: autosave stops and the editor shows a conflict,
  `editorConflict()`, with **Keep mine** and **Take theirs**.

### The size guard

**Status: today** (webrun-views' `wire/size.ts`). Values travel whole. A value above 256 KiB goes
with a warning; above 960 KiB (under the 1 MiB WebSocket frame of Cloudflare Workers) a client's
write or run is refused `too-large`, and an app's value is not sent. Large or binary content goes
by reference: a `uri` the page reads through the runtime's content route, as images and PDFs do.

## Changes reload views

**Status: today.** A view names the change tokens it follows in `on`; nobody calls
`Views.reload` by hand, and the server part never names a view.

![A change token to every view that declares it: 1 a Workflow's step calls the server part's greet; 2 the server part emits GreetingsChanged and the runtime half hears it; 3 the runtime half republishes it to every open view whose type lists it in on, hello's and any other fragment's; 4 each load reads through adapters again, as the runtime; 5 the hub sends each connection the values that changed](../diagrams/guide/05-change-reload.svg)

*Level 2: zooms into the change arrows of [one fragment in the lanes](01-architecture.md) (level 1); from the server part to every view.*

The token is declared in the contract, `fragments/org.statewalker.hello/src/api.ts`:

```ts
export const GreetingsChanged = change<Greetings>("greetings-changed");
```

The server part announces it after each greeting, from `fragments/org.statewalker.hello/src/server.ts`:

```ts
  greet: ({ state, emit }, name: string): number => {
    const count = state.get("count") + 1;
    state.put("count", count);
    state.put("last", name);
    emit(changed(GreetingsChanged, { count, last: name }));
    return count;
  },
```

The runtime half hears its server part's events and publishes each typed change on the
workspace; the runtime's view hub reloads the open views that declare the token, whichever fragment
they belong to, each once per turn. From `packages/core.sdk/src/fragment.ts`:

```ts
    const stop = listen((event) => {
      if (isChangeEvent(event))
        scope.workspace.publish({ kind: "change", id: event.change }, event.payload);
    });
```

The steps, as numbered: (1) a command, or a Workflow's step such as greet-later's, calls the
server part; (2) it emits the change; (3) the runtime half republishes it to every open view whose
type lists it; (4) each `load` reads through its adapters again, as the runtime; (5) the hub sends
each connection only the values that changed. Because the change comes from the server part, a
greeting made by a Workflow while nobody's command runs still updates every open tab.

A view of one thing can follow a change of that thing only: `changeWhen(Token, filter)` in `on`
reloads only the open views whose `filter(payload, params)` is true. The FSM process fragment's
debugger panels reload for their own run's acts, not for every act on any run
(`fragments/org.statewalker.fsm-process/src/changes.ts`):

```ts
export const ItsRunChanged = changeWhen(
  RunsChanged,
  (payload, params) => !payload.run || !params.run || payload.run === params.run,
);
```

A filter only narrows: announce the payload it reads (here `{ run }` from each act on one run), and
an announcement without it (`{}`) still reloads every view that follows the token.

## Texts in views

**Status: today.** `ctx.t(key, english, params)` translates with the fragment's texts (its
sidecar, such as `fragments/org.statewalker.notes/src/l10n/fr.json`), English as written when there
is none. Put labels in `data` (hello's `/labels`) and bind them; put every word the surface shows
there, the button labels included, so a language change reloads them. The view type's `title` is
translated as `views.<local name>`. Write layout in logical terms only: under a right-to-left
locale the page mirrors.

## Title and icon

**Status: today.** The hub sends the view type's `title` and `icon` with the surface, and the page
names the tab with them. The title also reaches the data model as `/title`. A fragment drawn only
in A2UI needs no client half for its tab ([client components](06-client-components.md)).

## Where a view opens

**Status: today.** `place` says where the type's views would like to open: one wish, or a list of
which the first that can be met is used.

```ts
    viewType({
      type: "org.example.notes/outline",
      title: "Outline",
      place: [
        { beside: "org.example.notes/note", side: "end", width: 280 },
        { zone: "aside" },
      ],
      // …
    }),
```

- **`{ zone }`**: `main`, the centre, with the editors; `side`, the column at its start; `aside`,
  the column at its end; `below`, under the centre; `floating`, a window over the dock, in a
  `corner` (`top-start`, `top-end`, the default, `bottom-start`, `bottom-end`). A side shows one
  view at a time: each has its icon in the bar at the page's start.
- **`{ beside, side }`**: next to an open view of the type `beside` names, at its `start`, `end`,
  `above`, `below`, or as a `tab` of its group. Of several, the last one in front. The wish can't be
  met while no view of the type is open.
- **`width`, `height`**: the size in pixels, optional. A view that joins a group keeps the group's.

Start and end are the reading direction's: the page mirrors them under a right-to-left locale.
What the person last chose for the type (the tab's menu) goes first, then an application's layout
(an entry's `zone`, or a `place` of its own, written as here),
then `place`, then a client half's `zone`, and the centre is last. What a layout
opens at the end and below starts closed, behind its icon in the bar; what a person or a command
opens there shows at once. A place is where a view opens the first time: a saved arrangement brings it back where the
person left it. A phone shows one view at a time, so nothing is placed there.

Choose the place by what the view is for:

| The view | Its place | Examples |
|---|---|---|
| is worked in: an editor, a document, a conversation | none: the centre | Notes, Wiki, a chat, Preview |
| finds or picks what the centre shows | `side`, or a tab of the explorer | Git, Search |
| follows or describes the work | `aside` | Jobs, Todos, Tally, Versions |
| lists what a check found | `below` | Problems, Tests |
| details another view | `beside` it, then a zone | a job under Jobs, Exports under Notes |

A type that opens one view per object (a job, a document's versions) first asks to be a tab of its
own type, `{ beside: JOB_TYPE, side: "tab" }`: otherwise each view splits the dock again.
End a list with a zone: the view it goes beside may be closed, or its fragment not installed.

## A view in another view

**Status: today.** A view can hold what other commands show. Its type declares `slots`, named places,
and draws each with the `slot(id, name)` builder; a call then names one as its `target`:

```ts
    viewType({
      type: "org.example.notes/note",
      slots: { below: { many: true } },
      components: () => [column("root", ["body", "below"]), text("body", bind("/body")), slot("below", "below")],
      actions: {
        async related({ object, ctx }) {
          const target = { slot: "below", in: object.id };
          await ctx.runtime.run(ShowSearch, { query: object.data.title }, { target });
        },
      },
      // …
    }),
```

`ShowSearch` belongs to any fragment and does nothing for it: `ctx.get(Views).open(ref)` reads the
call's target, and the commands it runs get the same one. In a slot the view opens as a copy of its
own, whose id `open` returns, so the same view may be a tab too. Return that id, not the one of the
`ref`. What the command then does by the `ref`'s id (`update`, `get`) is done to the copy. A command
that shows less in a slot reads `ctx.target`.

- **A slot** holds one call's view, the next taking its place, or with `many` one for each call. A
  `slots` function of the view gives those that depend on what it shows.
- **A target is a hint.** A slot that is not there, or in a view the caller does not see, leaves the
  view to open where it would without a target. A file's editor always opens in its tab.
- **A target may be a place** (`{ zone: "aside" }`): it goes before the type's own `place`, after
  what the person or the application's layout chose.
- **Who sees it**: a view in a slot runs as the caller of its command and is seen by whoever sees both
  it and the view it is in. It goes when that view closes.
- **Open through `ctx.get(Views)`.** `workspace.require(Views)` knows no call, so no target. It is what
  a subscription that outlives the call uses, with the id `open` returned. A view's `update` reaches
  its copies in slots too with `{ copies: true }`.

**What a command answers can be shown too**, when it opens no view itself. Run with a target, its
result is drawn there: by the result view its fragment contributes, else as a plain table made from
the answer's own shape. The search draws its hits so, in
`fragments/org.statewalker.search/src/views.ts`:

```ts
  resultView(Search, {
    icon: "search",
    data: ["labels", "reader"],
    async load(object, ctx, { args }) {
      object.data.title = args.query;
      // …
      object.data.labels = await hitLabels(ctx);
    },
    components: () => [{ id: "root", component: SEARCH_HITS }],
  }),
```

- `resultView(Command, …)` is a view type for a command of the same fragment: its data holds the
  call's `args` and `result`, and `load` adds what else the drawing needs.
- Nothing is drawn for an empty answer, or one that only names the view it opened (`surfaceId`). An
  answer over 256 KiB gives a line that says so.
- **An answer kept from before** is shown with `ctx.get(Views).show?.({ command, args, result, caller },
  target)`, and the command does not run again. The chat shows the calls of its agent so
  (`ShowAnswer`, `fragments/org.statewalker.chat/src/commands.ts`): what is drawn is what the agent
  got, a write is not repeated and no model is asked twice. An answer that no longer fits its
  command's `output` is not shown.

A view never ends up inside itself. The hub records what is in what, and these stop a chain of
views; `run` then answers `undefined`, and a line with an *Open* button stands in the slot:

| What | Stops |
| --- | --- |
| the same command with the same arguments, or the same view, already in the chain | a page that shows a search that shows the page |
| 3 slots deep | a call whose arguments change each time |
| 20 views in the slots of one outermost view, at any depth | a view that shows very many |

A view's `load` has no target and no caller, so a reload never shows anything new in a slot: fill
slots from commands and actions.

### Views in a text

**Status: today.** A Markdown text names what it shows itself: a `view` block a command, a picture's
address a file.

````md
```view
command: org.statewalker.search/search
args: { query: "roof insulation", limit: 5 }
```

![The plan](plan.pdf)
````

Each is a call, and each call a slot of the view that shows the text. `slotsIn(text, uri)` of
`@statewalker/system.files/embedded-calls` gives them for the type's `slots` function: a name made of the
call, with the call in it (`ViewSlot.call`). The page finds the same names in the text it draws and
asks for each once a reader sees it (`InstanceContext.embed`, or the shell's `Embed` in React), by
its name alone: what is run is what the runtime reads in the view's own text.

| The command | What happens |
|---|---|
| `access: "read"` and `embed: "at-once"` | it runs as the text is drawn, as the member who reads |
| `access: "read"` and `embed: "once-asked"` | a line says what it is; *Show* runs it (a question to a model) |
| any other | it is not run, and a line says so |

`system.files/show-file` shows a file to read. A fragment gives its files a view for it with
`provide(…, { view: Inline })`; without one, a viewer with nothing to type in is taken (`fields` is
empty), else the file's name. A view that is worked in there, as a drawing is once it is clicked, puts
its component in the shell's `PlacedDocument`: its tools stand over it, and the keys, the menus and the
Outline follow it while the focus is in it. Where no page of ours is, in a site built of notes, the
file's view `Picture` (`system.files`) is shown, an SVG. Declare `embed` only for a command that changes nothing at all, for anyone may have written the text:
one that answers an approval, stops a job or leaves a workspace has none, whatever its `access`.
A command about the page
it stands in declares `embedIn`, the argument that takes the file's address where the text leaves it
out.
The rules against views without end hold for these as for any other
call. A text over 256 K characters shows none.
The text stays what is indexed and what an agent reads, never what is shown in it.

### A chart

**Status: today.** `chart(id, bind("/costs"))` of `@statewalker/core.sdk/a2ui` draws a `ChartSpec` in the
view's data: `{ rows, kind?, x?, y?, by?, stack?, title? }`. The rows are objects, as a command
answers them. `x` is the first column and `y` the first column of numbers when they are absent; `by`
names the column whose values are the series. Names get bars, dates and numbers a line, unless `kind`
says `bar`, `line`, `area` or `dot`. The page's `Chart` draws it, and shows the same rows as a table;
rows with nothing to draw are that table alone. `chartData(spec)` gives what is drawn, or why nothing
can be, so a command can refuse rows before a page gets them.

A text needs no view for a chart: `org.statewalker.charts/chart` reads a CSV, TSV or JSON file, or
rows given with the call, as the member who reads.

````md
```view
command: org.statewalker.charts/chart
args: { file: data/costs.csv, x: month, y: cost, by: room }
```
````

### Filling a slot of another fragment's view

**Status: today.** A fragment can show something in every view that has a slot of a given name, as it
adds an item to another's menu. The view knows nothing of it. The notes show a note's links
under its text this way:

```ts
    filling(ShowLinksOf, {
      slot: BELOW_FILE,
      args: async ({ params }, ctx) => {
        const uri = String(params.uri);
        const shown = isNote(uri) && indexed(ctx.workspace);
        return shown && (await ctx.setting<boolean>(LINKS_BELOW)) ? { uri } : undefined;
      },
    }),
```

- **`slot`** is the name in the view types' `slots`. `BELOW_FILE` (`@statewalker/system.files/api`) is
  the place under a file in the Markdown and the rich-text editor; an editor offers it with
  `slots: { [BELOW_FILE]: { many: true } }` and `slot("below", BELOW_FILE)`.
- **`args`** gives the command's arguments for one view, from its `params`, or `undefined` to show
  nothing there. It is asked each time the view loads, so a setting that changes counts at once. It
  acts as the runtime, for all who see the view.
- **`title`** is written over it: the command's title, else. Translate it as `fillings.<slot>.<command>`. `order` places it among the others.

Each is a slot of its own with its call in it, so what holds for a `view` block holds here: the
command reads and declares `embed`, it runs as the member who reads once they see the place, and
the rules against views without end stop it. It takes no room from the 20 views of the text. Where
there is nothing to show, not even a line stands there; a failure is said.

### A chat in a page

A `view` block with the command `org.statewalker.chat/page` holds a chat about the page it is in, and
the setting *Ask about a page under it* shows one under every file. Each reader has their own: its view
is opened for them alone (`params.user`). Its session is made by the first message.

## Examples

- **Notes** (`fragments/org.statewalker.notes/src/views.ts`): a list drawn from the data model,
  one row per note, each row's buttons running actions with the note's id; and one component
  the client half registers, placed by name:

  ```ts
      // the client half's component: CodeMirror to write a note, sent back by `add`
      { id: "composer", component: "NoteEditor" },
      text("empty", bind("/empty"), "caption"),
      list("withCopy", "note", "/withCopy"),
      row("note", ["note.text", "note.open", "note.copy", "note.remove"]),
      text("note.text", bind("text")),
      ...act("note.open", bind("/open"), "open", { id: bind("id") }),
      ...act("note.copy", bind("/copy"), "copy", { id: bind("id") }),
      ...act("note.remove", bind("/remove"), "remove", { id: bind("id") }),
  ```

  Its view reads the notes through its `Notes` adapter (`ctx.get(Notes)`) and reloads on the
  typed change `NotesChanged` it declares (`on`).
- **Markdown's editor** (`fragments/org.statewalker.markdown/src/views.ts`): a view object per
  note, `editorRef(EDITOR, uri)` as its ref (`editor:<uri>`), its text a draft field, `watches`,
  `autosave`, `editorHead` and `editorConflict` from `@statewalker/core.sdk/a2ui`.
- **Jobs** (`fragments/system.jobs/src/views.ts`): a list and a detail view, each drawn by one
  client component (`{ id: "root", component: JOBS_PANEL }`), their actions refreshing as the
  member.

## Demo

```sh
cd apps/template && node scripts/run.ts serve   # then open http://127.0.0.1:8080/ in two tabs
```

Type a name in one tab: it appears in the other as you type (a draft field). Press **Greet**: both
tabs show the greeting and the new count (the change reloads the view). Press **Greet later**: ten
seconds later, with no command running, the count moves in both tabs (the Workflow's greeting
announces the same change). The page builds the fragments' web code first (under a minute).

The second tab, after the first typed "Grace" and pressed Greet; it typed and pressed nothing:

![The template's Hello view in a second tab: the name field shows Grace, typed in the first tab, and the greeting Hello, Grace! with the count](../diagrams/guide/05-hello-second-tab.png)

`node scripts/run.ts screenshots` takes the template's views on the browser host. The site's
*Elements* page runs two panes on one view object live.

## Reference

| Name | Shape | Declared in | Status |
| --- | --- | --- | --- |
| `viewType` | `viewType({ type, title?, icon?, place?, slots?, on?, fields?, data?, load?, components, actions?, watches?, autosave? })` | `packages/core.sdk/src/fragment.ts` | today |
| `viewObject` | `declare(ID).viewObject(local)`: `{ id, type }` | `packages/core.sdk/src/tokens.ts` | today |
| `change` / `changeToken` | `change<T>(local)`: a typed change id | `packages/core.sdk/src/tokens.ts` | today |
| `changed` | `emit(changed(Token, payload))` in the server part | `packages/core.sdk/src/errors.ts` | today |
| `Views` | adapter `runtime/views`: `open(ref)`, `reload(id)`, `close(id)`, `list()`, `get(id)`, `update(id, fields)` | `packages/core.sdk/src/runtime-api.ts` | today |
| `ViewRef` | `{ id, type, params }`; `params.user` for one member; `of`, `client` for one connection | `@statewalker/webrun-views/declarative` | today |
| A2UI builders | `column`, `row`, `text`, `field`, `list`, `act`, `button`, `image`, `divider`, `chart`, `slot`, `bind` | `packages/core.sdk/src/a2ui-messages.ts` | today |
| Charts | `chart`, `chartData`, `ChartSpec`, `MAX_SERIES` | `packages/core.sdk/src/a2ui-chart.ts` | today |
| Editor helpers | `Editor`, `editorRef`, `watchesOwn`, `editorHead`, `editorConflict` | `packages/core.sdk/src/a2ui-views.ts` | today |
| View hub | `RuntimeViews`, `audienceOf` | `packages/core.host/src/runtime-views.ts` | today |
| Targets | `runtime.run(Token, args, { target })`, `ctx.target`: `{ slot, in }` or a `ViewPlace` | `packages/core.sdk/src/views.ts` | today |
| `resultView` | `resultView(Command, { title?, icon?, data?, load?, components, actions? })` | `packages/core.sdk/src/fragment.ts` | today |
| Answers shown | `Views.show?({ command, args, result, caller }, target)` | `packages/core.sdk/src/runtime-api.ts` | today |
| Slots | `Slots`, `MAX_DEPTH`, `MAX_FILLINGS`, `MAX_RESULT` | `packages/core.host/src/view-slots.ts` | today |
| Field policies | `draft`, `versioned`, `continuous` | `@statewalker/webrun-views` | today |
| Size guard | warn above 256 KiB, refuse above 960 KiB | `@statewalker/webrun-views` (`wire/size.ts`) | today |
| Title and icon on the surface | the hub sends the view type's `title` and `icon` | `packages/core.host/src/runtime-views.ts` | today |
| `defineComponent` | catalog components defined once | not built | planned |
