---
title: Legend
description: "The colours, glyphs, arrows, lanes and names every diagram of the fragment guide uses, so a part looks and is called the same on every page."
---

# Legend

Every diagram of the [fragment guide](README.md) is drawn with one kit
(`site/scripts/diagram-kit.mjs`), so a part has the same colour, glyph and name on every page, an
interaction the same arrow, and every diagram the same five lanes. Read this page once; the rest
of the guide assumes it.

![Legend of the fragment guide's diagrams: fourteen kinds of part, each with its colour and glyph; nine kinds of arrow; the five lanes from clients on the left to host services on the right; and the conventions for dashed, dimmed and keyed parts and numbered steps](../diagrams/guide/legend.svg)

## The lanes

Every diagram places its parts in the same five lanes, left to right. A detailed diagram keeps
them and their places: it adds detail inside a lane, and dims what is outside its focus instead
of moving it.

| Lane | Holds | Its colour |
| --- | --- | --- |
| **Clients** | pages, AI agents and MCP clients, programs; a fragment's client half (`client.ts`) | blue |
| **Edge** | the one HTTP entry: checks the caller's Biscuit token, routes to the app runtime | gray |
| **App runtime** | one Durable Object per user and application: three columns, **views**, **commands**, **adapters**, and the **registry** as a band under them | violet frame |
| **Server parts** | each fragment's server part (its main instance), its storage, its keyed instances | orange |
| **Host services** | Workflows run by the host's engine, the catalog, the archive store | rose |

## The parts

One colour and one glyph per kind of part. The glyph sits in a part's top-right corner and
before a lane's title.

| Kind | Glyph | Colour | Stands for |
| --- | --- | --- | --- |
| Client | monitor | blue | a page, an AI agent or MCP client, a program; a fragment's `client.ts` |
| Edge | shield | gray | the HTTP entry that checks tokens |
| View | window | cyan | a view type, a view object, the view hub |
| Command | prompt | magenta | a command and its menu items |
| Adapter | plug | green | a gateway (`adapter(Token, forward(...))`) or a provider on a handle (`provide`) |
| Registry · catalog | index | olive | the runtime's registry of contributions; the host's catalog of fragments; the host's placement of names |
| Runtime machinery | chip | violet | the app runtime's own parts that are no view, command or adapter: the RPC link, the envelope, a runtime half's event relay, the loaded worker |
| Server part (DO) | cube | orange | a fragment's server part: its main instance, a Durable Object or a facet |
| Keyed instance | two cubes, two frames | deeper orange | one more Durable Object of the same fragment per key |
| Storage | cylinder | slate | SQLite, key-value, files |
| Workflow | three steps | rose | a Workflow, run by the host's engine |
| Archive store | box | brown | the fragments' code, by hash |
| Other fragment | puzzle piece, dashed | dark gray | a part of another fragment than the diagram's |
| Contract | page | gray | `api.ts`: `ID`, tokens and their types |

## The arrows

One style per kind of interaction. The colour ties an arrow to the lane it concerns; the dash
pattern tells it apart in print.

| Arrow | Style | Carries |
| --- | --- | --- |
| **A2UI** | cyan, solid, heads at both ends | surface updates to a client, its actions back |
| **HTTP · MCP · JSON API** | blue, solid | a request from a client or a program |
| **In-process call** | dark gray, solid, thin | inside the app runtime: a view's action runs a command |
| **Registry lookup** | olive, dotted | `ctx.get(Token)`: the registry answers with an adapter |
| **RPC, as the caller** | orange, solid, thick | an adapter calls its fragment's server part; the envelope names the caller |
| **Event · change** | violet, dashed | `ctx.emit(...)`, `changed(Token, ...)`: a server part's event, an adapter's typed change to the views that follow it |
| **Workflow** | rose, dash-dot, heads at both ends | `ctx.jobs.start(...)`; a step calls back through `env.server` |
| **Code loading** | brown, dotted, round | a runtime half or a server part loaded from the archive store |
| **Connector** | gray, solid, thin | a part uses or holds another (a server part's storage), or reads data (the catalog read as data) |

## The conventions

- **Dashed frame**: optional (a client half), planned, or another fragment's part.
- **Dimmed part**: outside the diagram's focus. It stays where the overview puts it.
- **Two frames**: a keyed instance, one of many.
- **Numbered badge**: the order of steps in a sequence, in the colour of the arrow it labels.
- **`code` in monospace**: a name as the code spells it.
- **Level and parent**: the overview is level 0 (`l0-overview.svg`), one fragment in the lanes is
  level 1 (`l1-fragment.svg`); every other diagram is level 2 and keeps their layout. Under each
  level 2 diagram a page writes one italic line that names its parent and what it zooms into:
  *Level 2: zooms into the server parts lane of the overview (level 0).*

## One name per thing

The guide calls each thing by one name, the platform's (statewalker-root's `GLOSSARY.md` and
[the parts and how they talk](../architecture.md)). A name in the right column is not used for it.

| Name | Is | Not |
| --- | --- | --- |
| **Fragment** | the unit of extension and distribution: one package, `defineFragment({ id, ... })` | plug-in, module |
| **Contract** | the fragment's `api.ts`: `ID`, its tokens and their types; the only file others import | interface file, manifest |
| **Token** | a typed string id, `<fragment id>/<local key>`, built by `declare(ID)`: a command token, an adapter token, a change token, a view object | key class, symbol |
| **Runtime half** | the fragment's `index.ts`: its contributions to the app runtime | client side, front end |
| **Server part** | the fragment's `server.ts` and the Durable Object (or facet) it runs in: storage, caches, Workflows | server half (older), backend, Fragment DO |
| **Fragment instance** | the server part's main instance, one per app runtime: `<user>/<app>/<fragment>` | main DO, root object |
| **Keyed instance** | one more Durable Object of the same fragment per key: `<...>/<fragment>:<key>` | child DO, shard |
| **Client half** | the fragment's `client.ts`: React components for custom view parts; optional | client plugin |
| **App runtime** | one Durable Object per user and application: the workspace, the registry, the views, the commands, the adapters | session, environment |
| **Registry** | the app runtime's contributions, found by token on the workspace tree | container, DI |
| **Contribution** | what `contributes: [...]` lists: a command, an adapter, a provider, a view type, a setting | extension (older) |
| **Workspace · project · resource** | the workspace tree adapters are provided on: `workspace://`, `project://`, `resource://` | folder (a resource may be a file) |
| **Handle** | the workspace, a mount, a project or a resource, as code holds it to ask adapters | node |
| **Adapter** | a typed object on a handle, found by token; views and commands use only adapters | service (informal at most) |
| **Gateway** | a fragment's own adapter to its server part, `adapter(Token, forward(...))`: acts as the caller | proxy, stub |
| **Provider** | `provide(Token, { level, mime, create })`: an adapter on a handle, chosen by level, MIME type and priority | factory |
| **Command** | a typed operation with input, output and errors; one API for people, agents, MCP and HTTP | action, endpoint, tool |
| **Handler** | the function `command(Token, run)` runs | listener |
| **Exposure** | one way a command is offered: `agent`, `mcp`, HTTP | export, publish |
| **Declared error** | `errors: { code: schema }` on a token, raised with `fail(Token, code, data)`; anything else is `internal` | exception |
| **Caller** | the principal a call acts for (`scope.caller`, the envelope); acting as the runtime is `asRuntime()` | user (one kind of principal) |
| **Envelope** | what the app runtime attaches to each call to a server part: app runtime, principal, teams, role | context, session |
| **View type** | `viewType(...)`: how a view object loads, draws (A2UI) and acts | widget, component |
| **View object** | one open view's UI state in the app runtime, served to every connection | view model |
| **View hub** | the app runtime's part that keeps the view objects and sends each subscriber its surface | view manager |
| **Surface** | a piece of UI as an A2UI message stream | screen, page |
| **Action** | what a client sends back from a surface: runs a view object's action | event, command (a different thing) |
| **Change token** | a typed key an adapter (or its server part) announces changes under; views list it in `on` | event, signal |
| **Event** | what a server part tells its runtime half by itself: `ctx.emit` | change (the typed one above) |
| **Workflow** | a durable program of steps, run by the host's engine, started by the server part | pipeline, FSM process |
| **Job** | a Workflow started for a caller: listed, followed and cancelled through system.jobs | task |
| **Edge** | the one HTTP entry that checks the caller's token | gateway (an adapter, above) |
| **Archive** | one fragment version's code, by hash, with its two halves as separate entries (`.` and `./server`) | bundle |
| **Archive store** | where a host keeps archives | registry (the runtime's, above) |
| **Catalog** | the host's list of fragments and versions on offer | marketplace, registry |
| **Host** | where app runtimes and fragment instances run: a browser tab (CellB), a server (Node, Bun, workerd), Cloudflare | runtime (the software), target |
| **Placement** | where a server part runs: its own Durable Object, or a facet | deployment |
