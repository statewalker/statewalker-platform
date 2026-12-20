// PROTOTYPE: typed tokens. A token is a string id with a type attached for the compiler only:
// `{ id: "system.files/content" }` at run time, `AdapterToken<FileContent>` for TypeScript. The id is the
// key everywhere (registry, RPC, URIs, the JSON API), so tokens survive bundles, isolates and the
// wire; the type parameter makes `handle.require(FileContent)` return a `FileContent` and makes a
// provider that returns something else a compile error.
//
// Sources: workspace.core's class keys (break across bundles and RPC), shared-adapters' string
// keys with a typed getter (`newAdapter<T>("model:x")`), the walkthrough's typed tokens
// (statewalker-root subjects/platform/research/porcelain-walkthrough.md). Kept: the string id of
// shared-adapters; the phantom type of the walkthrough.

import type { JsonSchema } from "./json-schema.js";
import type { View as ViewCopy } from "./views.js";

/** Phantom fields: never set, only read by the compiler. */
declare const ADAPTER: unique symbol;
declare const COMMAND_ARGS: unique symbol;
declare const COMMAND_RESULT: unique symbol;
declare const VIEW_RESULT: unique symbol;

/** An adapter id with the type of the object its providers return. */
export interface AdapterToken<T> {
  readonly kind: "adapter";
  readonly id: string;
  readonly [ADAPTER]?: T;
}

/** A route a command answers at (statewalker/statewalker-root#834): `<prefix>/http/<fragment
 * id>/<path>`, `path` of `[a-z0-9.-]` segments and `:name` parameters ("notes/:name"). */
export interface HttpRoute {
  readonly method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  readonly path: string;
}

/** A command id with the types of its arguments and its reply (both JSON). */
export interface CommandToken<A, R> {
  readonly kind: "command";
  readonly id: string;
  /** What running it needs (the authorizer's `class`, @statewalker/core.access): "write" when absent. */
  readonly access?: CommandAccess;
  /** Who may run it besides a person's page (ADR commands-exposures-and-agents): "agent",
   * "mcp", "http". */
  readonly expose?: readonly string[];
  /** Its arguments' JSON Schema: an MCP tool's `inputSchema`, checked before `run`. */
  readonly input?: JsonSchema;
  /** The route it also answers at, its arguments the route's parameters, the query's and the
   * body's (a JSON object); declaring one exposes it to "http". */
  readonly http?: HttpRoute;
  readonly [COMMAND_ARGS]?: A;
  readonly [COMMAND_RESULT]?: R;
}

/** A view name ("editor", "html") with the type `open()` resolves to. */
export interface ViewToken<R> {
  readonly kind: "view";
  readonly id: string;
  readonly [VIEW_RESULT]?: R;
}

export type Token = AdapterToken<unknown> | CommandToken<unknown, unknown> | ViewToken<unknown>;

export const adapterToken = <T>(id: string): AdapterToken<T> => ({ kind: "adapter", id });

/** A typed change a fragment announces on the workspace (`Workspace.publish`), usually from the
 * adapter that made it: "the greetings changed", with what changed as `T`. Views declare which
 * changes reload them (`ViewType.on`, `when`); nothing subscribes, so nothing is cleaned up when a
 * view closes, a fragment goes or the runtime sleeps. `T` must be cloneable. */
export interface ChangeToken<T> {
  readonly kind: "change";
  readonly id: string;
  /** A view's interest in this change: every one, or those `test` accepts for that view. */
  when(test?: (view: ViewCopy, change: T) => boolean): ChangeWatch;
}

/** What a view type declares it reloads on (`ViewType.on`). */
export interface ChangeWatch {
  readonly change: string;
  readonly test?: (view: ViewCopy, change: unknown) => boolean;
}

export const changeToken = <T = Record<string, never>>(id: string): ChangeToken<T> => ({
  kind: "change",
  id,
  when: (test) => ({
    change: id,
    ...(test ? { test: test as (view: ViewCopy, change: unknown) => boolean } : {}),
  }),
});

export type CommandAccess = "read" | "write" | "admin";

export const commandToken = <A, R>(
  id: string,
  meta: {
    access?: CommandAccess;
    expose?: readonly string[];
    input?: JsonSchema;
    http?: HttpRoute;
  } = {},
): CommandToken<A, R> => ({ kind: "command", id, ...meta });

export const viewToken = <R>(id: string): ViewToken<R> => ({ kind: "view", id });

/** What a view adapter is: something that opens, with string parameters from its URI. `context`
 * opens other views of the same resource (a chain: ast -> minified), cached and cycle-checked.
 * Only the kernel calls it: everyone else opens `resource.view(name, params)`. */
export interface View<R> {
  open(params: Record<string, string>, context: ViewContext): Promise<R>;
}

/** What a view gets to open the views it is made from. */
export interface ViewContext {
  open<R>(view: ViewToken<R> | string, params?: Record<string, string>): Promise<R>;
}

export type AdapterOf<K> = K extends AdapterToken<infer T> ? T : never;
export type ArgsOf<K> = K extends CommandToken<infer A, unknown> ? A : never;
export type ResultOf<K> = K extends CommandToken<unknown, infer R> ? R : never;

/** What a content view (html, thumb, meta) opens to: a body and its MIME type. */
export interface Rendition {
  mime: string;
  body: unknown;
}
