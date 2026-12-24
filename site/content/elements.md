---
title: Elements
description: "The parts of the StateWalker Platform and how they meet: core, fragments and commands; workspaces, mounts, projects and resources with their adapters; client and server parts; HTTP and RPC; tokens between fragments; view objects and A2UI; the shadcn/ui page."
agentSummary: "The parts and how they interact. The core is a fixed list of packages (the SDK, the shared host, one host per runtime, the shell, the UI kit); everything else is a fragment, one `defineFragment` object that contributes commands, adapters, view types, settings and menus under its own id. A command token (a typed id, not an access token) types a command (access level, `expose` to agents and MCP, JSON Schema `input`, optional HTTP route); commands run in the app runtime. A workspace holds mounts (where storage attaches), projects and their resources; fragments attach adapters to these handles by level and MIME type, and lookup falls back to the parent. Each fragment has a server part (methods in its own Durable Object, its fragment instance) and a client half (a page module: tabs, icons, React components). From outside everything is HTTP through the edge (JSON API, MCP, OpenAPI, WebSockets); inside, the Durable Objects call each other by RPC along fixed lines. Fragments never import each other: one publishes a contract (`api.ts`, tokens and types), another requires its token, and the app runtime resolves the provider. A view is a view object in the app runtime, described as A2UI components and sent as the same surface to every connection (tabs, phones, tests, agents); the page draws it with React, Tailwind and shadcn/ui."
---

This page maps the parts of the platform, each with real code that shows it. At the end, a table
says which part to write for a new feature.

| Part | What it is |
| --- | --- |
| **Core** | seven packages every application needs: the SDK, the shared host, the three hosts, the shell, the UI kit |
| **Fragment** | a feature: one object made with `defineFragment` |
| **Application** | a list of fragments, as data; a **catalog** is what a host can run |
| **Token** | a typed id: of an adapter, a command, or a resource view |
| **Command** | a function behind a command token, run in the app runtime |
| **Adapter** | an object a fragment provides for a token, at a level |
| **Workspace, mount, project, resource** | the handles adapters attach to |
| **Server part** | a fragment's methods in its own Durable Object, with its storage |
| **Client half** | a fragment's module in the page: tab titles, icons, React components |
| **View object** | a view's state in the runtime, drawn as an A2UI surface on every connection |

## A fragment

A fragment is one object. This is the hello fragment's: its id, its setting and its
default, the tokens it requires, and what it contributes. Its server part is a file of its own, and
the catalog pairs the two.

```ts src="fragments/org.statewalker.hello/src/index.ts"
```

Every key a fragment contributes starts with its id: the command `org.statewalker.hello/greet`,
the view type `org.statewalker.hello/hello`, the setting `org.statewalker.hello/greeting`. The
platform refuses a fragment that contributes under another id. A fragment's English texts are
inline; other languages are a **sidecar**, a fragment of translations only, named
`<id>.l10n`.

## Commands

A command token names a command and types it: its arguments, its result, and who may reach it.

- `access`: what a caller needs, `"read"`, `"write"` (the default) or `"admin"` (not to be confused
  with an adapter's level, below).
- `expose`: who else may call it. `"agent"` lets an agent's narrowed token run it, `"mcp"` makes
  it a tool on the runtime's MCP server, `"http"` serves it at `commands/<id>`.
- `input`: the schema of its arguments. The runtime checks it for every caller and shows it to
  agents.
- `http`: a route of its own, `{ method, path }`, served under the runtime's prefix at
  `http/<fragment id>/<path>`.

A runtime belongs to its owner, who can share it with members, each with a role. A command knows who
called it (`scope.caller`), and a command it runs acts for the same caller.

Any member may run any command their role allows through the JSON API (`api/run`). `expose` adds
another way to call a command; it never gives more access. The runtime's OpenAPI document lists what
a caller may use, filtered by their token.

Below, the template application runs with tally and todos, on CellB in this tab. Pick a command and
run it as yourself, or send the call an AI agent would send, over MCP. No AI runs here: the page
sends the request itself. Only the commands marked "agents too" are tools. The views underneath
belong to the same runtime, so what a command does shows there too.

<div class="swp-live" style="--swp-live: 43rem; --swp-live-phone: 81rem">
<p class="swp-live-wait" role="status">Starting the platform in this tab…</p>
<noscript><p>This example runs in your browser and needs JavaScript. It would show nine commands to run, and the views they change.</p></noscript>

```js cell
import { commands } from "@site/lib/demos/commands.tsx";

display(await commands());
```

</div>

## Workspaces, mounts, projects and resources

Each app runtime has one **workspace**, `workspace://<user>/<name>`. Under it:

- a **mount** is where a storage attaches: a directory, the browser's OPFS, an S3 bucket, a
  SQLite database. Its files are **resources**, `resource://<mount point>/<path>`, each with a
  MIME type from its extension.
- a **project** is a folder holding `.project/manifest.json`, or one the runtime's configuration
  declares; it is addressed `project://<name>`, and a resource knows its project
  (`resource.project`). The `system.files` fragment finds projects and answers core.sdk's
  `Projects` adapter; its `ProjectChanges` adapter is the stream of their files' changes.

Fragments attach **adapters** to these handles. A provider says the level (`workspace`, `mount`,
`project` or `resource`), optionally the MIME types, and how to create the adapter. The Markdown
fragment, for one, provides an `Outline` at the resource level for `text/markdown`, whose
`headings()` reads the file's headings
([`fragments/org.statewalker.markdown/src/adapters.ts`](https://github.com/statewalker/statewalker-platform/blob/main/fragments/org.statewalker.markdown/src/adapters.ts)).
The two fragments below show a provider in full.

Any fragment can then ask `resource.get(Outline)`. Lookup tries the handle's providers by
priority, then its parent's: a resource's parent is its mount, and a mount's is the workspace.

## The server part and the client half

A fragment runs in up to three places. Its **runtime half**, the contributions above, runs in the
app runtime. The other two are:

- its **server part**, `defineServer({ method(ctx, ...args) })`, runs in the fragment's own
  Durable Object, one per app runtime. `ctx` gives its storage (`state`, SQL tables, `files(spec)`),
  an access check for URIs, an alarm, and events to its runtime. Arguments and results are
  cloned, as RPC requires. ([Architecture](/architecture/#three-kinds-of-object) shows hello's.)
- its **client half** is a module the page loads from the runtime. It registers React components
  where a view needs more than A2UI's building blocks, and may place its views or name their tabs.
  A fragment whose views are all A2UI, as hello's are, has none: its view type names the tab
  (`viewType({ title, icon })`), and the hub sends the title, translated, and the icon with each
  surface. The PDF fragment's client half draws its viewer:

```tsx src="fragments/org.statewalker.pdf/client/client.tsx"
```

## HTTP and RPC

From outside, everything is HTTP, through the edge, under `/runtimes/<user>/<name>/`: the JSON
API (`api/<method>`), MCP (`mcp`), the OpenAPI document (`.well-known/openapi.json`), exposed
commands, fragments' own routes, files' content, and WebSockets for live views. Inside, the three
Durable Objects call each other by RPC, and only along fixed lines: the edge calls the runtime,
the runtime calls instances and profiles, an instance calls its runtime back.

## Between fragments

Fragments never import each other's code, and never call each other's instances. A fragment
publishes a **contract**, its `api.ts`: tokens and types, no implementation. Another fragment
imports the contract, names the tokens it needs in `requires`, and asks the workspace. The app
runtime answers with whichever fragment provides the token, and refuses to assemble when none
does.

Below is a complete pair. The greeter provides `Greeter`; the welcome
fragment requires it, keeps a count in its server part, and offers a command. `assemble` does what
the app runtime does on each wake, minus the Durable Objects: one registry, one workspace, every
fragment's contributions, and the check of what each requires.

```ts src="site/lib/two-fragments.ts"
```

It runs in this tab:

<div class="swp-live" style="--swp-live: 12rem; --swp-live-phone: 18rem">
<p class="swp-live-wait" role="status">Starting the platform in this tab…</p>
<noscript><p>This example runs in your browser and needs JavaScript. It would show two welcomes, counted 1 and 2, and a refusal when the greeter is missing.</p></noscript>

```js cell
import { assemble, greeter, Welcome, welcome } from "@site/lib/two-fragments.ts";

const { runtime } = assemble([greeter, welcome]);
const first = await runtime.run(Welcome, { name: "Ada" });
const second = await runtime.run(Welcome, { name: "Bob" });
let refused = "";
try {
  assemble([welcome]); // the welcome fragment alone
} catch (error) {
  refused = error.message;
}
display(html`<table>
  <thead><tr><th>Run</th><th>Answer</th></tr></thead>
  <tbody>
    <tr><td>welcome Ada</td><td>${first.message} (welcome ${first.count})</td></tr>
    <tr><td>welcome Bob</td><td>${second.message} (welcome ${second.count})</td></tr>
    <tr><td>without the greeter</td><td>refused, as it should be: ${refused}</td></tr>
  </tbody>
</table>`);
```

</div>

Several fragments may provide one token, and a fragment can list every provider with
`registry.match` (what other platforms call an extension point; here it is just contributions). The notes fragment's view lists every `NoteActions` provider as a button;
`org.statewalker.notes-export` adds Export by providing one, and requires `Notes` to read them
([its source](https://github.com/statewalker/statewalker-platform/blob/main/fragments/org.statewalker.notes-export/src/index.ts)).

## Views and A2UI

A view's state lives in the app runtime, as a **view object**: its fields (what the user types),
its data, and actions. Its fragment describes it once in A2UI, a format that describes a user
interface as data: text, rows, columns, fields, buttons and lists. Pages and agents both read it.
Every connection to the runtime gets the same **surface**, the view as it is drawn: two tabs, a
phone, a test, an agent. A field typed in one shows in the others.

The hello fragment's view is the `viewType` of its fragment above: its fields and data, its
`load`, its A2UI components and its actions, its tab's title and icon, and the typed change that
reloads it (`on: [GreetingsChanged]`), which its server part announces with each greeting.

Below, that view runs in this tab, on CellB, drawn twice by the platform's own renderer: two panes,
each a connection of its own to the runtime's view hub, as two tabs or two devices would hold one.
Type a name on the laptop and press Greet on the phone: both follow the one view object.

<div class="swp-live" style="--swp-live: 16rem; --swp-live-phone: 36rem">
<p class="swp-live-wait" role="status">Starting the platform in this tab…</p>
<noscript><p>This example runs in your browser and needs JavaScript. It would show one view in two panes.</p></noscript>

```js cell
import { twoViews } from "@site/lib/demos/two-views.tsx";

display(await twoViews());
```

</div>

## The page: shadcn/ui, Tailwind and React

The platform's page, `@statewalker/core.shell.browser`, draws every surface the runtime
sends, in a workbench of docked panels (a stack on a phone), with the platform's menus, dialogs
and notifications. It is built with React, Tailwind CSS v4 and shadcn/ui, whose components come
from one package, `@statewalker/core.ui.view-shadcn`. An application's page is one call:

```tsx src="apps/template/web/main.tsx"
```

A fragment whose views are all A2UI needs no React. One that needs a component A2UI lacks, such
as an editor, writes it in its `client/` folder with `core.ui.view-shadcn`, registers it in its client
half, and places it in a view by name. In a fragment's `src/` and in a package whose aspect is not
`view-*`, a lint rule refuses React: it belongs in a fragment's `client/` or in a `view-*` package.

## Which part do I write?

| To add | Write |
| --- | --- |
| a feature | a fragment in `fragments/<id>/`, from [`org.statewalker.hello`](/modules/fragments/org.statewalker.hello/) |
| its contract, for other fragments | `src/api.ts`: its `ID`, tokens and types |
| an action for people, agents or HTTP | a command token (`expose`, `input`, `http`) and its `command(...)` |
| a capability other fragments use | an adapter token and a `provide(...)` at its level |
| a use of another fragment's feature | its token in `requires`, and `workspace.require(Token)` |
| data kept per runtime | server part methods over their declared `ctx.state` or SQL tables |
| something on screen | a view type (A2UI) and a command that opens it |
| a component A2UI cannot draw | a React component in `client/`, on `core.ui.view-shadcn` |
| texts in other languages | a `<id>.l10n` sidecar |
| tests | a test application with `testApplication`, driven through commands |
| an application that has it | its id in `application.ts`, the fragment in `catalog.ts` |

You never write routing, sign-in, access checks, storage plumbing, settings storage or the view
transport: they are the platform's.

Next: [build a fragment](/build-a-fragment/).
