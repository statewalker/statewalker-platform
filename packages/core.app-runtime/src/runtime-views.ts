// The app runtime's view hub: the fragments' view types (`ViewType`, @statewalker/core.kernel/views)
// run on @statewalker/webrun-views' declarative views, the runtime's `CommandScope` as their
// context (statewalker/statewalker-root#806; NOTES.md §11, §13). What the module leaves to its
// host is here:
//
//   - an action gets its scope as `scope`, its caller the connection that ran it: the live
//     connections' tokens are kept here by client id, never sent to any client;
//   - component ids become UAX #31 identifiers (web_core refuses a surface over one dotted id),
//     for components a fragment writes by hand as well as for the builders' own;
//   - connections: who is served (`serve`, `connections`), as which user, and who only reads;
//   - `socketPort`, a WebSocket as the hub's `Port`.

import type { Component } from "@statewalker/core.a2ui";
import { type CommandScope, withCaller } from "@statewalker/core.kernel";
import type { ViewType } from "@statewalker/core.kernel/views";
import { type Port, serve } from "@statewalker/webrun-views";
import { type DeclarativeType, DeclarativeViews } from "@statewalker/webrun-views/declarative";

export type { ActionContext, View, ViewRef, ViewType } from "@statewalker/core.kernel/views";

// biome-ignore lint/suspicious/noExplicitAny: a view's values are whatever JSON its type keeps
type Json = Record<string, any>;

/** web_core accepts only UAX #31 identifiers as component ids; the fragments name theirs with
 * dots (`head.title`). Each id, and each reference to one (`child`, `children`, a template's
 * `componentId`), gets `_` for `.`. */
function identifiers(components: Component[]): Component[] {
  const id = (v: unknown) => (typeof v === "string" ? v.replaceAll(".", "_") : v);
  return components.map((c) => {
    const out: Component = { ...c, id: id(c.id) as string };
    if ("child" in c) out.child = id(c.child);
    if (Array.isArray(c.children)) out.children = c.children.map(id);
    else if (c.children && typeof c.children === "object") {
      const t = c.children as { componentId: string };
      out.children = { ...t, componentId: id(t.componentId) };
    }
    return out;
  });
}

/** A fragment's view type as a declarative one: its actions get `scope`, its components valid
 * ids. Made once per type, so the hub sees one object per type. */
const declared = new WeakMap<ViewType, DeclarativeType<CommandScope>>();
function declarative(type: ViewType): DeclarativeType<CommandScope> {
  let out = declared.get(type);
  if (!out) {
    const actions = type.actions;
    out = {
      ...type,
      components: (view) => identifiers(type.components(view).flat()),
      actions:
        actions &&
        Object.fromEntries(
          Object.entries(actions).map(([name, run]) => [
            name,
            ({ context, ...rest }) => run({ ...rest, scope: context }),
          ]),
        ),
    };
    declared.set(type, out);
  }
  return out;
}

/** The live connections' tokens by client id (connection -> its token). Several connections may
 * hold one id (a page reconnecting before its old socket is seen closed); each is removed by
 * itself when it stops. */
type Tokens = Map<string, Map<object, string | undefined>>;

/** The caller of an action by `client`: the token its live connections hold, if they all hold
 * the same one. Different tokens under one id give no caller (refused where one is needed)
 * rather than one connection's token lent to another. */
function callerOf(tokens: Tokens, client: string): string | undefined {
  const held = new Set(tokens.get(client)?.values());
  return held.size === 1 ? [...held][0] : undefined;
}

export class RuntimeViews extends DeclarativeViews<CommandScope> {
  /** The subscriber connections served now. */
  connections = 0;
  /** The connections that only read (a user given "read" on the runtime), by client id. */
  readonly #readOnly: Set<string>;
  readonly #tokens: Tokens;

  constructor(types: (type: string) => ViewType | undefined, scope: CommandScope) {
    const readOnly = new Set<string>();
    const tokens: Tokens = new Map();
    super({
      // Looked up live: the types come and go with the runtime's fragments.
      types: (name) => {
        const type = types(name);
        return type && declarative(type);
      },
      context: scope,
      // View objects are shared, so an action acts for the connection that ran it.
      actionContext: (by) => withCaller(scope, callerOf(tokens, by)),
      readOnly: (clientId) => readOnly.has(clientId),
    });
    this.#readOnly = readOnly;
    this.#tokens = tokens;
  }

  /** Writes fields as the app; the reload that follows is not awaited (see ViewsApi.update). */
  update(id: string, fields: Json): void {
    if (!this.hub.get(id)) return;
    for (const [field, value] of Object.entries(fields))
      this.hub.write({ id, field, value: value ?? null, by: "app" });
    void this.reload(id);
  }

  list(): string[] {
    return this.hub.list().map((o) => o.id);
  }

  #forget(client: string, connection: object) {
    const held = this.#tokens.get(client);
    held?.delete(connection);
    if (held && !held.size) this.#tokens.delete(client);
  }

  /** Serves the hub to one subscriber connection (webrun-views' server stub). `as`: the
   * authenticated user, whose client ids are "<user>/<claimed id>"; `readOnly`: they only read;
   * `token`: theirs, kept on the server for their actions (`CommandScope.caller`). */
  serve(port: Port, as?: { user: string; readOnly: boolean; token?: string }): () => void {
    this.connections++;
    const connection = {}; // this connection, as the key of its token under each id it claims
    const ids = new Set<string>(); // the client ids it claimed
    const stop = serve(
      this.hub,
      port,
      as && {
        clientId: (claimed) => {
          const id = `${as.user}/${claimed}`;
          if (as.readOnly) this.#readOnly.add(id);
          else this.#readOnly.delete(id);
          for (const other of ids) this.#forget(other, connection); // a new hello moves it
          ids.clear();
          ids.add(id);
          const held = this.#tokens.get(id) ?? new Map<object, string | undefined>();
          held.set(connection, as.token);
          this.#tokens.set(id, held);
          return id;
        },
      },
    );
    let stopped = false;
    return () => {
      if (!stopped) this.connections--;
      if (!stopped) for (const id of ids) this.#forget(id, connection);
      stopped = true;
      stop();
    };
  }
}

/** What a connection talks over (webrun-views' `Port`): a MessagePort, a WebSocket wrapped
 * with `socketPort`. */
export type { Port } from "@statewalker/webrun-views";

/** A WebSocket as a Port (both ends: the browser's and the Durable Object's accepted one). */
export const socketPort = (ws: {
  send(data: string): void;
  addEventListener(type: "message", l: (e: { data: unknown }) => void): void;
  removeEventListener(type: "message", l: (e: { data: unknown }) => void): void;
}) => ({
  postMessage: (data: string) => ws.send(data),
  addEventListener: (type: "message", l: (e: { data: unknown }) => void) =>
    ws.addEventListener(type, l),
  removeEventListener: (type: "message", l: (e: { data: unknown }) => void) =>
    ws.removeEventListener(type, l),
});
