---
title: Adapters
description: "Adapters are the only way a fragment's views and commands reach state: a fragment's gateway to its server part, providers on the workspace tree (workspace, mounts, projects, resources), resource views, extension points with many providers, and lookup by token as the caller."
---

# Adapters

An adapter is a typed object that sits in the app runtime, in process, and that views and commands
use to reach state: their own fragment's, another fragment's, the runtime's. A fragment's own
adapter is usually a **gateway**: a thin, mostly stateless object whose methods are RPC calls to
the fragment's server part, made as the caller. Other adapters are **providers** on the workspace
tree: a FilesApi on a mount, a note's content or outline on a resource, a builder or a nature on
the workspace. Code finds both the same way, by token: `ctx.get(Token)` in a command or a view,
`handle.get(Token)` on a handle. After this page you can declare a gateway, provide an adapter on a
handle, offer a resource view, contribute to an extension point, and know which caller each call
acts for.

![Level 2, the adapters column: a view type's load reaches the gateway as the runtime; a command's ctx.get(Token) gets a gateway created for its caller, a composing adapter, a provider on a handle or another fragment's adapter; the registry matches providers by token, level, MIME type and priority; the gateway calls the server part over RPC as the caller, and the server part's typed change goes back to the views](../diagrams/guide/03-adapters.svg)

*Level 2: zooms into the adapters column of the app runtime lane of [one fragment in the lanes](01-architecture.md) (level 1).*

The runtime half and the server part stay separate. Views and commands run in the app runtime and
never call the server part: only an adapter does. The server part keeps the data and knows no view.
Adapters are the seam between the two, which is why they stay thin: whatever must survive a sleep
belongs to the server part, since the runtime keeps no storage for a fragment's runtime half.

## Adapter tokens

**Status: prototype** (`declare(ID)`); `adapterToken` is **today**.

An adapter token is a typed string id, `<fragment id>/<local key>`, declared in the fragment's
`api.ts` next to the interface it stands for. Others import only that contract, never the code
that implements it.

From `fragments/org.statewalker.hello/src/api.ts`:

```ts
import { declare, type Infer, s } from "@statewalker/core.kernel/schema";

export const ID = "org.statewalker.hello";
const { command, adapter, change, viewObject } = declare(ID);
// …
export interface GreeterApi {
  greetings(): Promise<Greetings>;
  /** Counts a greeting of `name`; the new count. */
  greet(name: string): Promise<number>;
  // …
}
export const Greeter = adapter<GreeterApi>("greeter");
```

`Greeter.id` is `org.statewalker.hello/greeter`. A fragment may also spell the id by hand, with
the same result. From `fragments/org.statewalker.markdown/src/api.ts`:

```ts
export const Outline = adapterToken<Outline>(`${ID}/outline`);
export const RecentNotes = adapterToken<RecentNotes>(`${ID}/recent`);
```

An adapter token is a TypeScript type and nothing more: no schema. Adapters run in process and may
carry values that can't be cloned (a FilesApi, a function, a stream), and nothing outside the
runtime calls them. Only commands, which cross to agents, MCP and HTTP, carry schemas (see the
commands page, 04).

## The gateway: `adapter(Token, forward(...))`

**Status: prototype** (`forward`, `ServerOf`); `adapter(Token, factory)` is **today**.

A fragment whose adapter only forwards to its server part declares it in one line. From
`fragments/org.statewalker.hello/src/index.ts`:

```ts
    // the greetings, as the caller: a greeting later is the caller's job
    adapter(Greeter, forward("greetings", "greet", "greetLater", "greetingJob")),
```

`forward` lists the names it forwards, because types are erased at run time. The list is checked,
never trusted: a missing or extra name is a type error against `GreeterApi`. The gateway it makes
is frozen, answers no `then` (awaiting it calls nothing) and has no method outside the list. Each
method is one RPC call to the server method of the same name, **as the caller the adapter was
created for**.

The server part is checked against the same interface. From
`fragments/org.statewalker.hello/src/server.ts`:

```ts
/** Its stored state: the count of greetings and the last name. */
const state = {
  count: s.integer({ default: 0 }),
  last: s.nullable(s.string(), { default: null }),
};

const methods = {
  greetings: ({ state }): Greetings => ({ count: state.get("count"), last: state.get("last") }),
  greet: ({ state, emit }, name: string): number => {
    const count = state.get("count") + 1;
    state.put("count", count);
    state.put("last", name);
    emit(changed(GreetingsChanged, { count, last: name }));
    return count;
  },
  // …
} satisfies ServerOf<GreeterApi, typeof state>; // the gateway's methods, each with its context
```

`ServerOf<Api>` takes each method of `Api` and puts the server context first; a retyped or missing
method fails `tsc`. `api.ts` imports nothing from `server.ts`, and the runtime half imports it only
as a type, so the two halves build alone (the loading page, 08). From
`packages/core.kernel/src/fragment.ts`:

```ts
export type ServerOf<Api> = ServerMethods & {
  [K in keyof Api]: Api[K] extends (...args: infer A) => Promise<infer R>
    ? (ctx: ServerContext, ...args: A) => R | Promise<R>
    : never;
};
```

The server part announces a typed change (`emit(changed(GreetingsChanged, …))`); the runtime half
republishes it to the open views whose type lists it in `on` (the views page, 05). The server part
still knows no view.

## A composing adapter: `adapter(Token, (f) => impl)`

**Status: today.**

When an adapter does more than forward (it combines calls, reads a setting, uses other adapters,
or acts as the runtime on purpose), it is written as a factory. The factory gets an `AdapterLink`.
From `packages/core.kernel/src/fragment.ts`:

```ts
export interface AdapterLink<S = ServerMethods, St extends SettingValues = SettingValues> {
  id: string;
  workspace: Workspace;
  /** The caller the adapter acts for; undefined when it acts as the runtime (a view's `load`, a
   * fragment's `start`). */
  caller?: string;
  /** The server part, as the caller (ADR point 3). */
  server: Remote<S>;
  /** The server part's instance keyed `key` (instances.ts), as the caller. */
  instance(key: string): { server: Remote<S> };
  /** The same, acting as the runtime: an explicit choice. */
  asRuntime(): { server: Remote<S>; instance(key: string): { server: Remote<S> } };
  // …
  /** Announces a typed change: the open views whose type declares it (`on`) reload. */
  publish<T>(change: ChangeToken<T>, payload: T): Promise<void>;
}
```

No migrated fragment needs one yet; the kernel's type test shows the shape. From
`packages/core.kernel/tests/declaration-types.test.ts`:

```ts
  adapter<Greeter, typeof server, { greeting: string }>(Greeter, (f) => {
    expectTypeOf(f).toEqualTypeOf<AdapterLink<typeof server, { greeting: string }>>();
    expectTypeOf(f.server.greet).toEqualTypeOf<(name: string) => Promise<number>>();
    expectTypeOf(f.asRuntime().server.greet).toEqualTypeOf<(name: string) => Promise<number>>();
    // …
    return { greet: (name) => f.server.greet(name) };
  });
```

`f.server` acts as the caller. Acting as the runtime (the fragment's own background work) is
`f.asRuntime().server`, written out, so it can't happen by accident.

## `ctx.get(Token)`: the caller crosses fragments

**Status: today.**

Commands and views reach every adapter, their own and other fragments', with `ctx.get(Token)`.
From `packages/core.kernel/src/fragment.ts`:

```ts
export interface Ctx extends CommandScope {
  /** An adapter acting as this call's caller: the fragment's own or another fragment's (the
   * caller crosses fragments). A provider of the old form (`provide`) gives what it gives
   * everyone. Throws when nothing provides it. */
  get<T>(token: AdapterToken<T>): T;
```

Which caller an adapter acts for depends on who asks:

| Asked from | Acts as |
| --- | --- |
| a command's handler | the command's caller (the person, agent or program, or the command that ran it) |
| a view's `load` | the runtime: one view object serves every connection |
| a view's action | the connection's caller |
| another fragment's adapter reached from a command | that command's caller too |
| a fragment's `start` (its `scope.get(Token)`) | the runtime |
| `handle.getFor(Token, caller)` / `requireFor` (a provider's `create`, the runtime's own work) | `caller`, or the runtime for none |

`workspace.get(Token)` and `workspace.require(Token)` refuse a fragment's gateway: it is reached
only by naming who acts (statewalker/statewalker-root#1014).

The kernel makes this work by creating a fragment's gateway for each caller, while every other
provider gives everyone the same object. From `packages/core.kernel/src/adaptable.ts`:

```ts
  getFor<T>(token: AdapterToken<T>, caller: string | undefined): T | undefined {
    const providers = this.registry.match(this, token.id);
    if (!providers.some((p) => p.perCaller))
      return (providers.length ? this.get(token) : this.parent?.getFor(token, caller)) as
        | T
        | undefined;
    for (const p of providers) {
      const value = p.perCaller ? p.create(this, { caller }) : p.create(this);
      if (value !== undefined) return value as T;
    }
    return this.parent?.getFor(token, caller);
  }
```

Hello's `Greet` command uses its gateway like any other adapter. From
`fragments/org.statewalker.hello/src/index.ts`:

```ts
    command(Greet, async (ctx, { name }) => {
      const who = name.trim();
      const count = await ctx.get(Greeter).greet(who);
      return { message: `${await ctx.setting("greeting")}, ${who}!`, count };
    }),
```

### `requires` and lazy instances

**Status: today.**

A fragment names the tokens it uses from others in `requires` (hello's `requires: [L10n, Views]`).
When the runtime assembles, `checkRequires` refuses a fragment whose required token nothing
provides; a `requires` entry may also be a view token, met by any provider of that view. From
`packages/core.kernel/src/fragment.ts`:

```ts
export function checkRequires(registry: Registry, fragments: AnyFragment[]): void {
  for (const fragment of fragments)
    for (const token of fragment.requires ?? [])
      if (
        token.kind === "view"
          ? !registry.providers().some((p) => p.view === token.id)
          : !registry.has(token.id)
      )
```

Contributions are eager and instances lazy: every fragment's adapters are registered when the
runtime assembles, but a server part's instance wakes only on the first call a gateway makes. Until
then the gateway is a stand-in that costs nothing. How a call wakes an instance is on the RPC page
(07).

## The porcelain: workspace, mounts, projects, resources

**Status: today.**

![Level 2, the workspace tree: the workspace with providers at its level (hello's gateway, a Nature, NoteActions, RecentNotes); a project defined by its manifest; a mount where system.files provides ProjectFiles; a resource of type text/markdown with FileContent, Content, markdown's Outline and its html view; lookups walk up from the resource to its mount and from the mount and the project to the workspace](../diagrams/guide/03-workspace-tree.svg)

*Level 2: zooms into the registry band of the app runtime lane of the [overview](01-architecture.md) (level 0).*

The registry hangs every provider on a tree of **handles**, one workspace per app runtime:

| Handle | Address | Its parent | What it is |
| --- | --- | --- | --- |
| `Workspace` | `workspace://<user>/<app>` | none | the app runtime's whole workspace; the runtime's own adapters (`Views`, `Settings`, `Access`, `Vault`) sit here |
| `Mount` | `mount://<name>` | the workspace | where a storage attaches to the one composite file system; options such as `files` (its storage) |
| `Project` | `project://<name>` | the workspace | a folder with `.project/manifest.json` (or declared by the configuration): natures, builders, settings |
| `Resource` | `resource://<mountPoint>/<path>` | its mount | a file or folder; has a `mime` from its name |

`handle.get(Token)` asks the providers of the handle's own level first and, when none answers,
the parent. A resource's parent is its mount, so `resource.get(ProjectFiles)` finds the mount's.
From `packages/core.kernel/src/adaptable.ts`:

```ts
export type Level = "workspace" | "mount" | "project" | "resource";
```

Handles carry no identity: they are shared by every caller. The caller travels in the command's
context, and the access rules are applied where the data is (the server part checks
`ctx.access.check(uris)`; storages are filtered per caller). See the ADR *access in the porcelain*
(statewalker-root).

## Providers on handles: `provide(Token, { level, … })`

**Status: today.** A second argument to `create` (a link to the fragment) is **planned**.

A provider is an adapter offered on every handle of one level, optionally only for some MIME types
or file name endings, chosen by priority. Its `create(handle)` returns the adapter for that handle,
or `undefined` to decline (the next provider is tried). From
`packages/core.kernel/src/fragment.ts`:

```ts
export interface ProvideOptions<T, L extends Level> {
  level: L;
  /** The resources it takes: by MIME type ("image/*"), or by name (".md"); either matches. */
  mime?: readonly string[];
  extensions?: readonly string[];
  // …
  priority?: number;
  /** Only for adapters that are views: the view's result type must match the adapter's. */
  view?: T extends View<infer R> ? ViewToken<R> : never;
  /** The views a handle must offer for this provider to take it: an editor that reads the "text"
   * view is offered for every resource some fragment gives a text view, whatever its MIME type. */
  needs?: readonly (ViewToken<unknown> | string)[];
  /** Only for views whose result depends on the resource alone (not on settings, the time, the
   * caller): the kernel keeps one result per (params, resource version, registry revision). */
  cache?: boolean;
  /** The adapter for this handle, or `undefined` to decline. */
  create: (handle: HandleOf<L>) => T | undefined;
}
```

The registry picks providers by level, then MIME type or extension, then priority (higher wins).
From `packages/core.kernel/src/registry.ts`:

```ts
  /** Providers serving `handle`, best first; every id when `id` is omitted. */
  match(handle: Adaptable, id?: string): Provider[] {
    return this.#match(handle, (p) => !id || p.id === id, new Set());
  }
```

**system.files** gives every mount its storage and every resource its content. `ProjectFiles` on
the mount is itself a gateway to system.files' server part; `FileContent` on the resource asks its
mount for it. From `fragments/system.files/src/adapters.ts`:

```ts
  provide(FileContent, {
    level: "resource",
    create: (resource) => {
      const { files } = resource.mount.require(ProjectFiles);
      const path = `/${resource.path}`;
      const bytes = () => resource.memo(`${ID}/bytes`, () => tryReadFile(files, path));
      return {
        files,
        path,
        text: () => resource.memo(`${ID}/text`, () => tryReadText(files, path)),
        bytes,
        // …
      };
    },
  }),
```

`resource.memo(key, compute)` keeps a value until the resource changes (`resource.changed()`,
which `write` and `remove` call). The `ProjectFiles` adapter carries a FilesApi, a value no RPC
could clone: this is why providers stay in process.

**markdown** computes without any server part: its `Outline` reads a note through system.files'
`FileContent` and is offered only for Markdown. From
`fragments/org.statewalker.markdown/src/adapters.ts`:

```ts
  provide(Outline, {
    level: "resource",
    mime: ["text/markdown"],
    create: (resource) => ({
      headings: async (): Promise<Heading[]> =>
        (await outline(resource)).map(({ level, text }) => ({ level, text })),
    }),
  }),
```

A provider that needs its fragment's server part reaches it through the fragment's own gateway,
naming who acts: `handle.workspace.requireFor(Gateway, undefined)` for the runtime's own work, as
the build fragments' `Builder` providers reach their `State`.

## Resource views

**Status: today.** The `provideView` helper is **planned**.

![Level 2, a resource view in seven steps: an opener resolves resource+html://notes/a.md; the registry lists the html view's providers best first; markdown's Html view creates the adapter; the kernel calls open(params, context); the view reads FileContent, which asks the mount's ProjectFiles; ProjectFiles calls system.files' server part over RPC; the opener gets a cloneable Rendition](../diagrams/guide/03-resource-views.svg)

*Level 2: zooms into the registry band and the adapters column of the [overview](01-architecture.md) (level 0).*

A resource view is an address with parameters, `resource+<view>://<mountPoint>/<path>?params`: the
note as HTML, an image's thumbnail, a file's editor. It is not a fourth level: a view is a provider
on resources whose adapter has `open(params, context)`. From `packages/core.kernel/src/tokens.ts`:

```ts
export interface View<R> {
  open(params: Record<string, string>, context: ViewContext): Promise<R>;
}

/** What a view gets to open the views it is made from. */
export interface ViewContext {
  open<R>(view: ViewToken<R> | string, params?: Record<string, string>): Promise<R>;
}
// …
/** What a content view (html, thumb, meta) opens to: a body and its MIME type. */
export interface Rendition {
  mime: string;
  body: unknown;
}
```

markdown provides the well-known view `html` for Markdown. From
`fragments/org.statewalker.markdown/src/views.ts`:

```ts
  provide(HtmlView, {
    level: "resource",
    mime: ["text/markdown"],
    view: Html,
    create: (resource) => ({
      open: async () => {
        const theme = await f.setting(resource.mount, "theme");
        const html = await resource.memo(`${MARKDOWN}/html`, async () =>
          toHtml((await resource.require(FileContent).text()) ?? "", resource.uri),
        );
        return { mime: "text/html", body: `<article class="theme-${theme}">${html}</article>` };
      },
    }),
  }),
```

The steps of the diagram:

1. An opener (a command, a view's `load`, the workbench's rendition viewer) resolves the URI:
   `workspace.resolve("resource+html://notes/a.md")` gives a `ResourceView`, and `.open()` opens
   it. `resource.view("html", params).open()` does the same from a handle;
   `.openWith(providerId)` is Open With.
2. The registry lists the view's providers for that resource, best first
   (`registry.views(resource, "html")`), keeping only those whose `needs` are met.
3. The first whose `create` does not decline makes the view.
4. The kernel calls `open(params, context)`. A view built on another view opens it only through
   `context.open(...)`; the kernel names a cycle instead of hanging.
5. The view reads its resource through adapters: here `FileContent`, which asks the mount's
   `ProjectFiles`.
6. `ProjectFiles` calls system.files' server part over RPC.
7. The opener gets a `Rendition` `{ mime, body }`, which is cloneable because it may cross the
   runtime's boundary. With `cache: true` the kernel keeps one result per (provider, view, params,
   resource version, registry revision).

Well-known view names are bare (`text`, `html`, `thumb`, `meta`, `ast`, `editor`); any other is
`<fragment id>.<name>`, which `declare(ID).view(local)` builds. Views have no streams: byte streams
stay below them, and rich in-process objects are adapters, not views. Editors pick views by `needs`
(an editor that reads `text` is offered for every resource with a text view).

## Extension points: one token, many providers

**Status: today.** Natures' and builders' facts declared as data on `provide` are **planned**.

![Level 2, an extension point: Builders from build-astro and build-bundle, a Nature from build-astro and NoteActions from notes-export are providers at the workspace; the notes view, the build fragment and system.files' natures list all of them with registry.match; a builder's pipeline calls its own server part](../diagrams/guide/03-extension-points.svg)

*Level 2: zooms into the registry band and the adapters column of the [overview](01-architecture.md) (level 0).*

`get(Token)` answers with the best provider. An extension point wants all of them: the reader
calls `registry.match(handle, Token.id)` and asks each provider's `create`. The token's owner
declares the interface; any fragment provides it.

The notes view shows one button per note action. From
`fragments/org.statewalker.notes/src/views.ts`:

```ts
const actionsOf = (workspace: Workspace): { key: string; provider: Provider }[] => {
  const seen = new Map<string, number>();
  return workspace.registry.match(workspace, NoteActions.id).map((provider) => {
    const n = seen.get(provider.source) ?? 0;
    seen.set(provider.source, n + 1);
    return { key: `${provider.source}#${n}`, provider };
  });
};
```

The **build family** works the same way. system.files declares `Nature`, the build fragment
declares `Builder`, and each builder fragment provides both. From
`fragments/org.statewalker.build-astro/src/index.ts`:

```ts
    // its server part, as the runtime: a build is the runtime's own work
    adapter<AstroServerApi, typeof server>(AstroServer, (f) => {
      const runtime = f.asRuntime();
      return {
        storage: instanceStorage(runtime),
        isolated: () => runtime.server.isolated(),
        build: (project, npm) => runtime.server.build(project, npm),
      };
    }),
    provide(Builder, {
      level: "workspace",
      facts: BUILDER,
      create: (workspace) => {
        const astro = workspace.requireFor(AstroServer, undefined);
        return {
          ...BUILDER,
          storage: astro.storage,
          pipeline: (target) => pipeline(target, astro),
        };
      },
    }),
    provide(Nature, {
      level: "workspace",
      facts: NATURE,
      create: () => ({
        ...NATURE,
        detect: (project) => ASTRO_CONFIGS.some((c) => project.has(c)),
      }),
    }),
```

The build fragment reads every builder, and refuses one that claims another fragment's id. From
`fragments/org.statewalker.build/src/builds.ts`:

```ts
    for (const p of ws.registry.match(ws, Builder.id)) {
      const spec = p.create(ws) as BuilderSpec | undefined;
      if (!spec?.id) continue;
      if (spec.id !== p.source && !spec.id.startsWith(`${p.source}/`)) {
        console.warn(`${p.source} contributes the builder "${spec.id}", not its own`);
        continue;
      }
      if (!out.some((s) => s.id === spec.id)) out.push(spec);
    }
```

**Natures** say what a project is: each `Nature` provider's `detect` runs over the project's
listing (cheap and synchronous), its result kept for the project's change version; a project's
manifest turns natures on or off, and a nature may name fragments the owner is asked to install.
**Builders** build the projects of their nature, keeping their engines' state in their own server
part.

Today a nature's id, title and fragments are known only by calling `create()`, which needs the
fragment's code loaded. Declaring them as data on `provide`, so a catalog reads them without
running anything, is **planned** (research 07, step 7).

## Storage backends

**Status: today** (`registerFilesBackend`); **planned**: declared `bindings.backends`.

A mount names its storage (`{ backend, root, … }`), and system.files' server part opens it through
the host's files backends. A fragment adds a kind of storage by registering a backend in the
server's process. From `fragments/system.s3/src/backend.ts`:

```ts
registerFilesBackend("s3", async (spec) => {
  const s3 = spec.s3 as S3Connection | undefined;
  if (!s3) throw new Error('The "s3" backend needs a connection ({ s3: { endpoint, bucket, … } })');
  // …
```

This runs when the module is imported, a side effect a catalog can't see. The declaration API
replaces it with a declared entry, `bindings.backends` (module and export), on the pattern of
`bindings.objects`, and the host gains `catalogBackends`: **planned** (research 07, step 7). The
`add-adapter` skill covers both forms.

## The demo

The notes application composes system.files, markdown, image, PDF and notes over one workspace.
Its scenario on Node writes a note and reads it through views another fragment contributes, and
lists what each resource offers:

```sh
cd apps/notes && node scripts/run.ts node
```

Look at step 2 (`resource+html: {"mime":"text/html","body":"<article …"}`,
`org.statewalker.markdown/outline: [...]`, and the view recomputed after a write) and step 5
(`photo.png offers: [...]`: the providers of one PNG, which differ between two runtimes with
different fragments). The scenario passes every step on this branch.

To click through it yourself:

```sh
cd apps/notes && node scripts/run.ts serve   # then open http://localhost:8080
```

Open `readme.md` in the explorer: the Markdown editor is a view (`editor`) markdown provides;
*Open With* lists every provider of that view for the file.

## Reference

| Name | Shape | Declared in | Status |
| --- | --- | --- | --- |
| `declare(ID).adapter<T>(local)` | an `AdapterToken<T>` with id `<ID>/<local>` | `packages/core.kernel/src/tokens.ts` | prototype |
| `adapterToken<T>(id)` | the same, id spelled out | `packages/core.kernel/src/tokens.ts` | today |
| `adapter(Token, forward(...names))` | the gateway: as the caller, frozen, no `then` | `packages/core.kernel/src/fragment.ts` | prototype |
| `adapter(Token, (f: AdapterLink) => impl)` | a composing adapter, created per caller | `packages/core.kernel/src/fragment.ts` | today |
| `ServerOf<Api>` | the server methods that answer `Api`, `ctx` first | `packages/core.kernel/src/fragment.ts` | prototype |
| `AdapterLink` | `server`, `instance(key)`, `asRuntime()`, `setting`, `publish`, `caller` | `packages/core.kernel/src/fragment.ts` | today |
| `ctx.get(Token)` | the adapter, acting as the call's caller | `packages/core.kernel/src/fragment.ts` (`Ctx`) | today |
| `handle.get(Token)` / `require(Token)` | the best provider at the handle's level, else the parent's | `packages/core.kernel/src/adaptable.ts` | today |
| `Workspace`, `Mount`, `Project`, `Resource` | the handles; `workspace://`, `mount://`, `project://`, `resource://` | `packages/core.kernel/src/workspace.ts` | today |
| `provide(Token, { level, mime, extensions, title, priority, view, needs, cache, create })` | a provider on a handle | `packages/core.kernel/src/fragment.ts` | today |
| `create(handle, link)` | a provider with its fragment's link | research 07, step 1 | planned |
| `View<R>`, `ViewContext`, `Rendition` | `open(params, context)`; `{ mime, body }` | `packages/core.kernel/src/tokens.ts` | today |
| `resource.view(name, params).open()`, `.openWith(id)` | open a resource view | `packages/core.kernel/src/workspace.ts` | today |
| `provideView(ViewToken, { …, open })` | a view with one token | ADR *resource-views*, decision 5 | planned |
| `registry.match(handle, id)` | every provider, best first | `packages/core.kernel/src/registry.ts` | today |
| `Nature`, `NatureSpec` | `{ id, title, fragments, detect }` at the workspace | `fragments/system.files/src/api.ts` | today |
| `Builder`, `BuilderSpec` | a builder at the workspace | `fragments/org.statewalker.build/src/api.ts` | today |
| `NoteActions` | `{ run(notes) }` at the workspace | `fragments/org.statewalker.notes/src/api.ts` | today |
| `checkRequires(registry, fragments)` | refuses a fragment whose `requires` nothing provides | `packages/core.kernel/src/fragment.ts` | today |
| `registerFilesBackend(name, open)` | a kind of storage, registered by import | `packages/core.app-runtime/src/files-backends.ts` | today |
| `bindings.backends` | a storage backend as a declaration | research 07, step 7 | planned |
