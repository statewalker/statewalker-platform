---
title: For AI agents
description: "Rules, a decision table, complete file templates and a checklist for an AI agent that develops a new StateWalker fragment: the parts and lanes, what may call what, the declaration API, the commands that verify a fragment, and the mistakes the prototypes found."
---

# For AI agents: developing a fragment

This page is for an AI agent (or a hurried developer) that writes a new fragment. It puts the
rest of the guide into rules you can check, a table from "I need X" to the API and the page that
explains it, complete file templates that compile and pass their tests on this branch, and the
commands that verify the work. Each rule links the page with the reasons. The repository's
skills (`.claude/skills/`: `create-fragment`, `add-command`, `add-adapter`, `add-server-part`,
`add-view`, `compose-app`, `run-on-hosts`) walk the same steps, test first.

**Status.** Everything here is the declaration API as decided (ADR *fragment-declaration-api*,
statewalker-root, amended 2026-12-21). On `main` today: `command(Token, run, { menu })`,
`fail`, `ctx.get`, `ctx.t`, change tokens, `viewType` with `title` and `icon`,
`testApplication`. A **prototype** on this branch (`claude/gracious-bohr-rn79a2`), may change
before 0.1.0: `declare(ID)`, the schema builders `s.*`, `s.from`, `forward`, `ServerOf`, `via`,
`failed`/`isFailed`, `ctx.command`/`ctx.commands`, `commandsOf`, `isFail`, `contributes` as an
array, `declaredContributions`, the `./server` entry, `withServer`, `fragmentPackage`,
`instancesOf`. **Planned:** settings declared inline, the S4 build (`api.json`), the hub
sending a view's title and icon (so no client half for a tab), Workflows by value.

## The mental model

![Level 1: the hello fragment part by part in the same lanes: client.ts in the clients lane, optional; its view type, commands and the Greeter adapter in the app runtime with its contributions in the registry; its server part with defineServer methods, storage and keyed instances; its Workflow and its archive in the host lane; api.ts under all of them](../diagrams/guide/l1-fragment.svg)

1. A fragment is one package: `api.ts` (the contract), `index.ts` (the runtime half), `server.ts`
   (the server part), and a client half only for React components.
2. Five lanes, left to right: clients, edge, app runtime, server parts, host services
   ([legend](legend.md)).
3. The runtime half runs in the app runtime: views, commands, adapters, registered by token.
4. The server part is the fragment's Durable Object: its state, its keyed instances, its
   Workflows. It knows no view and no command.
5. Clients reach the app runtime only through the edge, which checks the caller's token.
6. Views (A2UI) and commands use adapters; adapters are the only code that calls the server part.
7. The fragment's own gateway (`adapter(Token, forward(...))`) is an RPC to the server part, as
   the call's caller. Arguments and results are cloned.
8. The server part announces changes (`emit(changed(Token, payload))`); open views that declare
   the token reload.
9. Fragments meet only through tokens (`ctx.get(Token)`, commands), never by importing code: they
   import each other's `api.ts` alone.
10. One command serves people (menus, views), agents, MCP and the JSON API alike.

Who may call whom is the table in [the architecture overview](01-architecture.md), "Who may call
whom".

## The rules

Each rule is a check you can make on your diff.

| # | Rule | Why, where |
| --- | --- | --- |
| R1 | Commands and views run in the runtime half; state lives in the server part. Never put a command or a view in `server.ts`, never keep state in `index.ts`. | [01](01-architecture.md), [02](02-server-part.md) |
| R2 | Adapters are the only gateway to the server part. A command or a view calls `ctx.get(Adapter).method()`, never the server part. | [03](03-adapters.md) |
| R3 | A command runs another command through `ctx`: `ctx.command(Token)(input)`, `ctx.commands(api).name(input)` or `ctx.runtime.run(Token, input)`. Never call its handler. | [04](04-commands.md), "Transparent command calls" |
| R4 | A call acts as its caller. The gateway (`forward`) does it for you. Acting as the runtime is written out: `f.asRuntime().server`, only for the fragment's own background work. A view's `load` acts as the runtime; its actions as the connection's member. | [07](07-runtime-and-server-rpc.md), "Who a call acts as" |
| R5 | Only cloneable values cross RPC: plain data, no functions, no class instances, no live objects. | [07](07-runtime-and-server-rpc.md), "What may cross" |
| R6 | `api.ts` imports only `@statewalker/core.kernel` (and `/schema`), other fragments' `/api`, and at most a schema library through `./schema`. No implementation code. | [04](04-commands.md), ADR point 11 |
| R7 | Every key comes from `declare(ID)`: `command("greet", …)` is `<ID>/greet`. Never write `` `${ID}/greet` `` by hand for a token. | [04](04-commands.md) |
| R8 | Schemas are the kernel's builders `s.*` (plain JSON Schema). A library (Valibot, zod 4, ArkType) goes through `./schema`: `declare(ID, { toJsonSchema })` or `s.from(schema, toJsonSchema)`. No refinements or transforms. | [04](04-commands.md), "Schemas" |
| R9 | Exported types are read from tokens or kernel schemas: `ResultOf<typeof Token>`, `ArgsOf<…>`, `Infer<typeof KernelSchema>`. Never `v.InferOutput` or `z.infer` of a library schema. | below, "Common mistakes" |
| R10 | A server method that returns another (keyed) instance's answer writes its return type out, or its type depends on itself. Adapter interfaces in `api.ts` spell every method's `Promise<…>`. | [02](02-server-part.md), "Keyed instances" |
| R11 | No `version` in source: it comes from `package.json`. `defineFragment` takes none. | [08](08-loading-and-catalogs.md) |
| R12 | The runtime half never imports `./server` as a value. `import type` only; the host pairs the halves (`withServer`, `fragmentPackage`). | [08](08-loading-and-catalogs.md), "A module per half" |
| R13 | A server part answers a declared error as data, `return failed(code, data)`: a thrown error crosses RPC without its fields. | [04](04-commands.md), "A declared error from the server part" |
| R14 | A handler ends with a declared error by `fail(Token, code, data)`; the code is declared in the token's `errors`. Anything else thrown becomes `internal`. | [04](04-commands.md), "Declared errors" |
| R15 | `server.ts` checks its methods against the adapter's interface: `methods satisfies ServerOf<Api, typeof state>`. | [02](02-server-part.md) |
| R16 | Texts are English inline at each use, `ctx.t(key, english, params)`; every other language only in the `./l10n` sidecar. | [05](05-views-and-a2ui.md), "Texts in views" |
| R17 | Every behaviour starts as a red test through the fragment's commands; then the code. | [09](09-testing-and-demos.md) |
| R18 | A server part keeps its values in its declared `state` (`defineServer(methods, { state })`, `s.*` schemas, `s.map` for computed keys), read and written with `state.get`/`put`/`delete`. A schema change is additive (an optional field, a new key, a default); an incompatible change takes a new key name. Tables go in `ctx.storage.sql`. | [02](02-server-part.md), "Stored state" |

## I need X: use Y

| I need | Use | Status | See |
| --- | --- | --- | --- |
| an action for people, agents, MCP | a token `command("add", { title, input, output, errors, access, expose })` in `api.ts`, a handler `command(Token, async (ctx, input) => …, { menu })` in `index.ts` | prototype (`declare`), today (handler) | [04](04-commands.md), skill `add-command` |
| a command that only forwards to an adapter method | `command(Token, via(Adapter, "method"), { args: (input) => [...] })` | prototype | [04](04-commands.md), "Declaring a forward" |
| to run another command, typed | `ctx.command(Token)(input)`, `.settle(input)`, `ctx.commands(api).name(input)`; outside a command `commandsOf(runner, api)`; tell a failure with `isFail(e, Token, code)` | prototype | [04](04-commands.md), "Calling a command" |
| the fragment's own gateway to its server part | `adapter(Token, forward("a", "b"))`, its interface in `api.ts`, `ServerOf<Api>` in `server.ts` | prototype | [03](03-adapters.md), skill `add-adapter` |
| an adapter that combines calls, settings or other adapters | `adapter(Token, (f) => impl)`: `f.server` as the caller, `f.setting`, `f.publish` | today | [03](03-adapters.md), "A composing adapter" |
| a capability on a mount, a project or a resource (by MIME type) | `provide(Token, { level, mime, create })` | today | [03](03-adapters.md), "Providers on handles" |
| a view | `viewObject("name")` in `api.ts`, `viewType({ type, title, icon, on, fields, data, load, components, actions })`, a Show command | today | [05](05-views-and-a2ui.md), skill `add-view` |
| a React component in a view | a client half (`client/client.tsx`, `activate(renderer)`), `client: { source, components }` in `defineFragment` | today | [06](06-client-components.md), skill `add-view` |
| state that survives a sleep | `state: { key: s.integer({ default: 0 }), family: s.map(schema) }` in `defineServer`, `ctx.state.get`/`put`/`delete`/`map(name)` in a server method; SQLite tables (`ctx.storage`) | today | [02](02-server-part.md), skill `add-server-part` |
| a long job (minutes, a restart in between) | a Workflow in the server part: `workflow(fn)`, `defineServer(methods, { workflows })`, named by its value: started by a server method `ctx.jobs.start(flow, …)`, its instances `workflowOf(ctx, flow)`; never by its name; reached from a command through the adapter | today | [02](02-server-part.md), "Workflows" |
| state per computation (a run, a document) | a keyed instance: `instancesOf<typeof server>(ctx).get(key)` in the server part, `f.instance(key).server` in an adapter | today, `instancesOf` prototype | [02](02-server-part.md), "Keyed instances" |
| a setting | `settings: { key: default }` and `setting({ key, group, title, type })` in `defineFragment`; read with `await ctx.setting<T>("key")` | today (`setting`), prototype (`ctx.setting`), inline settings planned | [04](04-commands.md) |
| a text in the interface language | `await ctx.t("view.key", "English {n}", { n })`, the key in `src/l10n/<locale>.json` | today | [05](05-views-and-a2ui.md) |
| to tell open views to reload | a change token `change<T>("x-changed")` in `api.ts`, `emit(changed(Token, payload))` in the server part, `on: [Token]` in the view type | today | [05](05-views-and-a2ui.md), "Changes reload views" |
| a declared error | `errors: { code: s.object({...}, { description: "Message {field}" }) }` on the token; `failed(code, data)` in the server part; `fail(Token, code, data)` in a handler | today (`fail`), prototype (`failed`) | [04](04-commands.md) |
| the fragment in an application | its id in `Application.fragments`, its halves paired in `catalog.ts` | today | [08](08-loading-and-catalogs.md), skill `compose-app` |

## The files of a new fragment

The templates below are a complete fragment, `org.statewalker.bookmarks`: three commands for
people, agents and MCP (two of them pure forwards), a declared error from the server part, a view
with a list, a sidecar. They are hello's files generalised. The same files are in the repository
at `.claude/skills/create-fragment/template/`, which `create-fragment` copies; they compile with
`tsc --noEmit`, build with `tsdown` (an `api.d.ts` naming no schema library) and pass their 11
tests on this branch. Rename `bookmarks` everywhere you copy them. `tsconfig.json` and
`vitest.config.ts` are hello's, unchanged.

### `package.json`

The four entries: `.` (the runtime half), `./api` (the contract), `./server` (the server part)
and `./l10n` (the sidecar). Each with `source` first, which the test and build tools read. A
fragment with a client half adds `./client` (`fragments/org.statewalker.hello/package.json`).

```json
{
  "name": "@statewalker/fragment.bookmarks",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "description": "The fragment `org.statewalker.bookmarks`: a list of bookmarks, added, listed and removed by people, agents and MCP, kept in the fragment's server part.",
  "bugs": {
    "url": "https://github.com/statewalker/statewalker-platform/issues"
  },
  "homepage": "https://github.com/statewalker/statewalker-platform/tree/main/fragments/org.statewalker.bookmarks#readme",
  "author": {
    "name": "Mikhail Kotelnikov",
    "email": "mikhail.kotelnikov@gmail.com"
  },
  "license": "MIT",
  "repository": {
    "type": "git",
    "url": "git+https://github.com/statewalker/statewalker-platform.git",
    "directory": "fragments/org.statewalker.bookmarks"
  },
  "exports": {
    ".": {
      "source": "./src/index.ts",
      "types": "./dist/index.d.ts",
      "import": "./dist/index.js",
      "default": "./dist/index.js"
    },
    "./api": {
      "source": "./src/api.ts",
      "types": "./dist/api.d.ts",
      "import": "./dist/api.js",
      "default": "./dist/api.js"
    },
    "./server": {
      "source": "./src/server.ts",
      "types": "./dist/server.d.ts",
      "import": "./dist/server.js",
      "default": "./dist/server.js"
    },
    "./l10n": {
      "source": "./src/l10n/index.ts",
      "types": "./dist/l10n/index.d.ts",
      "import": "./dist/l10n/index.js",
      "default": "./dist/l10n/index.js"
    },
    "./package.json": "./package.json"
  },
  "files": [
    "dist",
    "src"
  ],
  "scripts": {
    "build": "tsdown",
    "test": "vitest run",
    "typecheck": "tsc --noEmit",
    "clean": "rimraf dist",
    "lint": "biome check --write .",
    "format": "biome format --write ."
  },
  "dependencies": {
    "@statewalker/core.kernel": "workspace:^",
    "@statewalker/system.l10n": "workspace:^"
  },
  "devDependencies": {
    "@statewalker/core.app-runtime": "workspace:^",
    "@statewalker/core.host.node": "workspace:^",
    "@types/node": "catalog:",
    "rimraf": "catalog:",
    "tsdown": "catalog:",
    "typescript": "catalog:",
    "vitest": "catalog:"
  },
  "sideEffects": false
}
```

### `tsdown.config.ts`

```ts
import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts", "src/api.ts", "src/server.ts", "src/l10n/index.ts"],
  unbundle: true,
  format: ["esm"],
  dts: true,
  sourcemap: true,
  clean: true,
  // `.js` / `.d.ts` to match the `exports` of package.json.
  outExtensions: () => ({ js: ".js", dts: ".d.ts" }),
});
```

### `src/api.ts`: the contract

```ts
// The bookmarks fragment's public contract: its id, its commands (title, input, output, errors),
// its adapter, its typed change and its view. It imports only the kernel's declaration and schema
// API, so a build can evaluate it into `api.json`.

import type { Failed } from "@statewalker/core.kernel";
import { declare, type Infer, s } from "@statewalker/core.kernel/schema";

export const ID = "org.statewalker.bookmarks";
const { command, adapter, change, viewObject } = declare(ID);

/** The longest title, in characters. */
export const MAX_TITLE = 200;

const Url = s.string({
  pattern: /^https?:\/\/\S+$/,
  maxLength: 2000,
  description: "The page's address (http or https)",
});
const Title = s.string({
  pattern: /\S/,
  maxLength: MAX_TITLE,
  description: `Its title (1 to ${MAX_TITLE} characters)`,
});
const BookmarkSchema = s.object({ url: s.string(), title: s.string() });
const ListSchema = s.object({ items: s.array(BookmarkSchema) });

/** A bookmark: its address and its title. */
export type Bookmark = Infer<typeof BookmarkSchema>;
/** Every bookmark, in the order added. */
export type BookmarkList = Infer<typeof ListSchema>;

/** Adds a bookmark; every bookmark. */
export const AddBookmark = command("add", {
  title: "Add bookmark",
  expose: ["agent", "mcp"],
  input: { url: Url, title: Title }, // a record of schemas: a strict object
  output: ListSchema,
  errors: {
    exists: s.object({ url: s.string() }, { description: 'Already bookmarked: "{url}"' }),
  },
});

/** Every bookmark. */
export const ListBookmarks = command("list", {
  title: "Bookmarks",
  access: "read",
  expose: ["agent", "mcp"],
  input: {},
  output: ListSchema,
});

/** Removes the bookmark of `url`; every bookmark left. */
export const RemoveBookmark = command("remove", {
  title: "Remove bookmark",
  expose: ["agent", "mcp"],
  input: { url: s.string({ description: "The bookmark's address" }) },
  output: ListSchema,
  errors: {
    "not-found": s.object({ url: s.string() }, { description: 'No bookmark "{url}"' }),
  },
});

/** Opens the Bookmarks view. */
export const ShowBookmarks = command("show", {
  title: "Bookmarks",
  access: "read",
  output: s.object({ surfaceId: s.string() }),
});

/** The bookmarks, as commands, views and other fragments reach them: the runtime half's only
 * gateway to the server part, acting as its caller (`ServerOf<BookmarksApi>` in server.ts). */
export interface BookmarksApi {
  list(): Promise<BookmarkList>;
  /** `failed("exists")` when `url` is bookmarked already. */
  add(url: string, title: string): Promise<BookmarkList | Failed<"exists", { url: string }>>;
  /** `failed("not-found")` when no bookmark has `url`. */
  remove(url: string): Promise<BookmarkList | Failed<"not-found", { url: string }>>;
}
export const Bookmarks = adapter<BookmarksApi>("bookmarks");

/** The bookmarks changed: the server part announces it, open views that declare it reload. */
export const BookmarksChanged = change<BookmarkList>("bookmarks-changed");

/** The Bookmarks view's object (one per runtime) and its type. */
export const BookmarksView = viewObject("bookmarks");
```

### `src/server.ts`: the server part

```ts
// The bookmarks fragment's server part (its Durable Object, one per app runtime), the package's
// `./server` entry, built and loaded apart from the runtime half. It keeps the bookmarks in its
// declared `state`, announces each change, and answers declared errors as data. It knows no view.

import {
  changed,
  defineServer,
  failed,
  type ServerContext,
  type ServerOf,
} from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";
import { type Bookmark, type BookmarkList, type BookmarksApi, BookmarksChanged } from "./api.js";

/** Its stored state: the bookmarks, none at first. */
const state = {
  items: s.array(s.object({ url: s.string(), title: s.string() }), { default: [] }),
};
type Ctx = ServerContext<typeof state>;

const itemsOf = ({ state }: Ctx): Bookmark[] => state.get("items");

function save({ state, emit }: Ctx, items: Bookmark[]): BookmarkList {
  state.put("items", items);
  emit(changed(BookmarksChanged, { items }));
  return { items };
}

const methods = {
  list: (ctx) => ({ items: itemsOf(ctx) }),
  add: (ctx, url: string, title: string) => {
    const items = itemsOf(ctx);
    if (items.some((b) => b.url === url)) return failed("exists", { url });
    return save(ctx, [...items, { url, title }]);
  },
  remove: (ctx, url: string) => {
    const items = itemsOf(ctx);
    if (!items.some((b) => b.url === url)) return failed("not-found", { url });
    return save(
      ctx,
      items.filter((b) => b.url !== url),
    );
  },
} satisfies ServerOf<BookmarksApi, typeof state>; // checked against the gateway's interface in api.ts

export const server = defineServer(methods, { state });
```

### `src/index.ts`: the runtime half

```ts
// The bookmarks fragment's runtime half: its gateway to the server part, one declaration per
// command, its view. Its contributions are data (an array). It never imports ./server.js: the
// host pairs the two halves.

import {
  adapter,
  command,
  defineFragment,
  fail,
  forward,
  isFailed,
  Views,
  via,
  viewType,
} from "@statewalker/core.kernel";
import { act, bind, column, field, list, row, text } from "@statewalker/core.kernel/a2ui";
import { L10n } from "@statewalker/system.l10n/api";
import {
  AddBookmark,
  Bookmarks,
  BookmarksChanged,
  BookmarksView,
  ID,
  ListBookmarks,
  RemoveBookmark,
  ShowBookmarks,
} from "./api.js";

export default defineFragment({
  id: ID,
  title: "Bookmarks",
  requires: [L10n, Views],
  contributes: [
    // the gateway: forwards these methods to the server part, as each call's caller
    adapter(Bookmarks, forward("list", "add", "remove")),

    // a handler: what the command adds to the forward (here, trimming), then the adapter
    command(AddBookmark, async (ctx, { url, title }) => {
      const answer = await ctx.get(Bookmarks).add(url, title.trim());
      if (isFailed(answer)) return fail(AddBookmark, "exists", { url });
      return answer;
    }),
    // pure forwards: no handler, still run here through the adapter, as the caller
    command(ListBookmarks, via(Bookmarks, "list")),
    command(RemoveBookmark, via(Bookmarks, "remove"), { args: ({ url }) => [url] }),
    command(
      ShowBookmarks,
      async (ctx) => ({ surfaceId: await ctx.get(Views).open(BookmarksView) }),
      { menu: { menu: "view", group: "5", icon: "link" } },
    ),

    // the Bookmarks view: one object per runtime; reloads when the bookmarks change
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
          name: await ctx.t("view.name", "Title"),
          add: await ctx.t("view.add", "Add"),
          remove: await ctx.t("view.remove", "Remove"),
        };
        object.data.items = (await ctx.get(Bookmarks).list()).items;
        object.data.status ??= "";
        object.fields.url ??= "";
        object.fields.name ??= "";
      },
      components: () => [
        column("root", ["title", "form", "items", "status"]),
        text("title", bind("/title"), "h4"),
        row("form", ["url", "name", "add"]),
        field("url", bind("/labels/url"), bind("/url")),
        field("name", bind("/labels/name"), bind("/name")),
        ...act("add", bind("/labels/add"), "add", {}, "primary"),
        list("items", "item", "/items"),
        row("item", ["item.title", "item.remove"]),
        text("item.title", bind("title")),
        ...act("item.remove", bind("/labels/remove"), "remove", { url: bind("url") }),
        text("status", bind("/status"), "caption"),
      ],
      actions: {
        /** Adds the bookmark typed; a refusal shows why. */
        async add({ object, ctx }) {
          const r = await ctx.command(AddBookmark).settle({
            url: String(object.fields.url),
            title: String(object.fields.name),
          });
          object.data.status = "value" in r ? "" : r.error.message;
        },
        /** Removes the bookmark of the row's `url`. */
        async remove({ object, input, ctx }) {
          const r = await ctx.command(RemoveBookmark).settle({ url: String(input.url) });
          object.data.status = "value" in r ? "" : r.error.message;
        },
      },
    }),
  ],
});
```

### `src/l10n/index.ts`: the sidecar

Beside it, `de.json`, `fr.json` and `ru.json`, each with the same keys: every `ctx.t` key and the
keys the chrome derives from the contributions (`menus.<menu>.<command id>`; a setting adds
`settings.<key>.title` and `.description`).

```ts
// The translation sidecar of org.statewalker.bookmarks: its German, French and Russian texts,
// one <locale>.json each. Nothing else of the fragment imports it.

import { defineSidecar } from "@statewalker/core.kernel";
import { ID } from "../api.js";
import de from "./de.json" with { type: "json" };
import fr from "./fr.json" with { type: "json" };
import ru from "./ru.json" with { type: "json" };

export default defineSidecar({ of: ID, locales: { de, fr, ru } });
```

### `tests/contract.test.ts`

```ts
// The fragment's contract as a package: its id is its api's ID, every command is under it, the
// tokens are plain data, and the package pairs its halves.

import { fragmentPackage } from "@statewalker/core.host.node/testing";
import { contractProblems, declaredContributions } from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import runtimeHalf from "../src/index.js";

const fragment = await fragmentPackage(new URL("..", import.meta.url));

test("the fragment is its api's ID; every command is under it; agents get add, list, remove", () => {
  expect(fragment.id).toBe(api.ID);
  const commands = Object.values(api).filter(
    (v) => typeof v === "object" && (v as { kind?: unknown }).kind === "command",
  ) as { id: string }[];
  for (const c of commands) expect(c.id.startsWith(`${api.ID}/`), c.id).toBe(true);
  expect(api.AddBookmark.expose).toEqual(["agent", "mcp"]);
  expect(api.ShowBookmarks.expose).toBeUndefined();
});

test("every command declares its title, its output and descriptions", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data", () => {
  for (const [name, value] of Object.entries(api))
    expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});

test("the runtime half stands alone; the package pairs it with its server part", () => {
  expect(runtimeHalf.server).toBeUndefined();
  expect(declaredContributions(runtimeHalf)?.map((c) => c.kind)).toEqual([
    "adapter",
    "command",
    "command",
    "command",
    "command",
    "viewType",
  ]);
  expect(Object.keys(fragment.server ?? {})).toEqual(["list", "add", "remove"]);
});
```

### `tests/app.test.ts`

```ts
// The bookmarks fragment on its own test application: its commands as people, agents and MCP run
// them, its view on a subscriber, what survives a sleep, what a stranger is refused.

import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { commandsOf } from "@statewalker/core.kernel";
import l10n from "@statewalker/system.l10n";
import { expect, test } from "vitest";
import * as api from "../src/api.js";

// its runtime half and its server part, paired from its package's entries (`.`, `./server`)
const bookmarks = await fragmentPackage(new URL("..", import.meta.url));
const ADA = { url: "https://example.org/ada", title: "Ada" };

async function bookmarksApp() {
  const app = await testApplication([l10n, bookmarks], { owner: "alice" });
  return { app, b: commandsOf(app, api) };
}

test("add and list; the list survives a sleep", async () => {
  const { app, b } = await bookmarksApp();
  expect(await b.addBookmark({ ...ADA, title: " Ada " })).toEqual({ items: [ADA] });
  app.sleep();
  expect(await b.listBookmarks({})).toEqual({ items: [ADA] });
}, 60_000);

test("a refused input, and each declared error", async () => {
  const { b } = await bookmarksApp();
  await expect(b.addBookmark({ url: "ftp://x", title: "x" })).rejects.toThrow(/http or https/);
  await expect(b.addBookmark({ ...ADA, title: " " })).rejects.toThrow(/1 to 200/);
  await b.addBookmark(ADA);
  await expect(b.addBookmark(ADA)).rejects.toThrow(`Already bookmarked: "${ADA.url}"`);
  // over the test application a failure keeps its message only (the edge drops its code)
  await expect(b.removeBookmark({ url: "https://nowhere" })).rejects.toThrow(
    'No bookmark "https://nowhere"',
  );
}, 60_000);

test("the view adds the bookmark typed, shows it, and removes it from its row", async () => {
  const { app, b } = await bookmarksApp();
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await b.showBookmarks({});
  await tab.until(() => tab.model(surfaceId)?.labels);
  expect(tab.model(surfaceId).title).toBe("Bookmarks");
  await tab.write(surfaceId, "/url", ADA.url);
  await tab.write(surfaceId, "/name", ADA.title);
  expect(await tab.act(surfaceId, "add")).toEqual({ ok: true });
  await tab.until(() => tab.model(surfaceId).items?.length === 1);
  await b.addBookmark({ url: "https://example.org/bob", title: "Bob" }); // elsewhere: it reloads
  await tab.until(() => tab.model(surfaceId).items?.length === 2);
  expect(await tab.act(surfaceId, "remove", { url: ADA.url })).toEqual({ ok: true });
  await tab.until(() => tab.model(surfaceId).items?.length === 1);
}, 60_000);

test("agents and MCP get add, list and remove, not the view; a stranger is refused", async () => {
  const { app } = await bookmarksApp();
  const tools = ((await app.call("tools")) as { name: string }[]).map((t) => t.name);
  expect(tools).toEqual(
    expect.arrayContaining([
      "org_statewalker_bookmarks__add",
      "org_statewalker_bookmarks__list",
      "org_statewalker_bookmarks__remove",
    ]),
  );
  expect(tools).not.toContain("org_statewalker_bookmarks__show");
  await expect(app.runAs("mallory", api.AddBookmark, ADA)).rejects.toThrow();
}, 60_000);
```

### `tests/l10n.test.ts`

```ts
// The sidecar org.statewalker.bookmarks.l10n is complete: every text the fragment asks
// (`ctx.t("<key>", …)`) and the keys its contributions derive (its menu item), in de, fr and ru.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const SRC = join(import.meta.dirname, "..", "src");
const SIDECAR = join(SRC, "l10n");
const asked = readdirSync(SRC)
  .filter((f) => f.endsWith(".ts"))
  .flatMap((f) => [...readFileSync(join(SRC, f), "utf8").matchAll(/\bt\(\s*"([^"]+)"/g)])
  .map((m) => m[1] as string);
const KEYS = [...new Set([...asked, "menus.view.org.statewalker.bookmarks/show"])].sort();

test.each(["fr", "de", "ru"])("%s has every key, and only those", (locale) => {
  const texts = JSON.parse(readFileSync(join(SIDECAR, `${locale}.json`), "utf8")) as Record<
    string,
    string
  >;
  expect(Object.keys(texts).sort()).toEqual(KEYS);
  for (const [key, text] of Object.entries(texts)) expect(text.trim(), key).not.toBe("");
});
```

### `README.md`

The module template (`docs/module-readme.md`); `pnpm run docs` fills the two marked parts.

````md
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
````

## The checklist

Run every command from the repository's root. Each step ends on its check.

1. **Name it.** Id `org.statewalker.<name>`, folder `fragments/<id>`, package
   `@statewalker/fragment.<name>`. Check: `ls fragments` shows the id free.
2. **Copy the template.** `cp -r .claude/skills/create-fragment/template fragments/<id>`, then
   `cp fragments/org.statewalker.hello/{tsconfig.json,vitest.config.ts} fragments/<id>/` if
   missing; rename `bookmarks` in every file (`grep -rn bookmarks fragments/<id>` finds none
   left). `pnpm install`, then `pnpm --filter "@statewalker/fragment.<name>^..." run build`.
   Check: the package's tests run (red or green, never an import error).
3. **Contract.** Write `src/api.ts`: every command, adapter interface, change and view. Check:
   `pnpm --filter @statewalker/fragment.<name> typecheck`.
4. **Red.** Rewrite `tests/contract.test.ts` and `tests/app.test.ts` for your commands, views and
   refusals. Check: they fail on the missing behaviour (`No command "<id>/…"`, a wrong value),
   never on an import.
5. **Green.** Write `src/server.ts` (methods, `satisfies ServerOf<Api>`) and `src/index.ts`
   (gateway, commands, views). Check: the tests of step 4 pass unchanged.
6. **Languages.** Every `ctx.t` key and derived key in `src/l10n/{de,fr,ru}.json`. Check:
   `tests/l10n.test.ts` passes.
7. **Document.** `README.md` from the template; `pnpm run docs`; a row in `docs/modules.md`
   (fragments table and sidecars table); `pnpm run map`. Check: `pnpm run test:repo` passes.
8. **Add it to an application** (skill `compose-app`): its id in `application.ts`, its halves
   paired in `catalog.ts`, its package in `package.json`, `@source` lines in `web/styles.css`.
   From `apps/template/catalog.ts`:

   ```ts
   // hello's halves are built apart (prototype P1): its runtime half, its server part, its version
   const hello = withServer(helloRuntime, helloServer, { version: helloPackage.version });
   ```

   Check: the application's tests pass.
9. **Run it on the hosts** (skill `run-on-hosts`): `node scripts/run.ts <host>` in the
   application's folder, for node, workerd, cellb, bun, browser. Check: each ends
   `OK: every step passed`.

## Commands that verify

```sh
pnpm --filter "@statewalker/fragment.<name>..." run build   # it and what it depends on
pnpm --filter @statewalker/fragment.<name> test
pnpm --filter @statewalker/fragment.<name> typecheck
pnpm exec biome check --write fragments/<id>                # only your folder
pnpm run lint:check && pnpm run format:check                # the exit code is the verdict
pnpm run docs && pnpm run test:repo                         # READMEs current, repository rules
cd apps/<app> && node scripts/run.ts node                   # and workerd, cellb, bun, browser
```

## Common mistakes

Found by the prototypes of the declaration API (research 07–10, statewalker-root).

- **A library type in `api.d.ts`.** `export type Greeting = v.InferOutput<typeof Greeting>` over a
  raw Valibot schema makes the built `api.d.ts` import `valibot`, or inline 650 KB of its types.
  Write exported types over kernel schemas (`Infer<typeof s.object(...)>`), over `s.from(...)`, or
  as `ResultOf<typeof Token>`. Check: `grep -c "valibot\|zod" dist/api.d.ts` is 0.
- **`{}` is a strict object.** In a token, a record of schemas (`input: { name: Name }`, and
  `input: {}`) is a *strict* object: no other property passes. An open object, a result that may
  grow, is `s.object({...})`.
- **A stale `dist/`.** Fragment tests resolve other workspace packages from their `dist/`. After
  a change in the kernel or another package, build first
  (`pnpm --filter "@statewalker/fragment.<name>^..." run build`), or the test sees the old code;
  a fragment built without the kernel's `dist/` writes its tokens as `any`.
- **Returning the server stub.** A hand-written adapter `(f) => f.server` gives the remote Proxy
  itself: an `await` of it, or returning it from an `async` function, calls a server method named
  `then`. Use `forward(...)`, which answers no `then` and refuses names it does not list.
- **`ctx.setting` is untyped** until settings are declared inline (planned): write the type,
  `await ctx.setting<string>("greeting")`, and keep `settings: { greeting: "Hello" }` beside the
  `setting({...})` contribution.
- **The test helper drops a failure's code.** Over `testApplication` a declared error arrives as
  an error with its message; check it with `rejects.toThrow("<message>")`. `isFail(e, Token,
  code)` works inside a command (`ctx.command(Token)`).
- **Forgetting to pair the halves.** A runtime half used alone has no server part and fails at
  its first server call: tests use `fragmentPackage(new URL("..", import.meta.url))`, catalogs
  `withServer(runtime, server, { version })`.
- **A `throw new Error` in the server part for a declared error.** Its code is lost across RPC and
  the caller gets `internal`. Return `failed(code, data)`.
- **A field and a data key with the same name** in a view (`fields: ["title"]` beside
  `data.title`) share one model: the view's title shows in the form. Name fields for what is
  typed.

## Reference

| Name | Where | Status |
| --- | --- | --- |
| `declare(ID, { toJsonSchema? })` → `{ command, adapter, change, viewObject }` | `packages/core.kernel/src/schema.ts` | prototype |
| `s.string`, `s.integer`, `s.object`, `s.strict`, `s.array`, `s.enum`, `s.union`, `s.nullable`, `s.optional`, `s.record`, `s.json<T>`, `s.from` | `packages/core.kernel/src/schema.ts` | prototype |
| `defineFragment({ id, title, requires, settings, contributes: [...] })` | `packages/core.kernel/src/fragment.ts` | today; array form prototype |
| `adapter(Token, forward(...))`, `adapter(Token, (f) => impl)`, `provide(Token, {...})` | `packages/core.kernel/src/fragment.ts` | prototype, today, today |
| `command(Token, run, { menu })`, `command(Token, via(A, "m"), { args })` | `packages/core.kernel/src/fragment.ts` | today, prototype |
| `defineServer(methods, { state, workflows })`, `ServerOf<Api, typeof state>`, `workflow(fn)`, `instancesOf` | `packages/core.kernel/src/fragment.ts` | today, prototype, today, prototype |
| `fail`, `failed`, `isFailed`, `isFail`, `changed` | `packages/core.kernel/src/errors.ts` | today, prototype, prototype, prototype, today |
| `ctx.get`, `ctx.t`, `ctx.setting`, `ctx.command`, `ctx.commands` (`Ctx`) | `packages/core.kernel/src/fragment.ts` | today, today, prototype, prototype, prototype |
| `callOf`, `commandsOf`, `settle` | `packages/core.kernel/src/calls.ts` | prototype |
| `ArgsOf`, `ResultOf`, `ErrorsOf` | `packages/core.kernel/src/tokens.ts` | today |
| `testApplication`, `fragmentPackage` | `packages/core.host.node/src/testing.ts` | today, prototype |
| `withServer`, `declaredContributions` | `packages/core.kernel/src/fragment.ts` | prototype |
