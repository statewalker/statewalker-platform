// The app runtime's view hub: the fragments' view types (`ViewType`, @statewalker/core.sdk/views)
// run on @statewalker/webrun-views' declarative views, the runtime's `CommandScope` as their
// context (statewalker/statewalker-root#806; docs/platform-notes.md §11, §13). What the module leaves to its
// host is here:
//
//   - an action gets its scope as `scope`, its caller the connection that ran it: the live
//     connections' tokens are kept here by client id, never sent to any client;
//   - component ids become UAX #31 identifiers (web_core refuses a surface over one dotted id),
//     for components a fragment writes by hand as well as for the builders' own;
//   - connections: who is served (`serve`, `connections`, `members`), as which user, and who
//     only reads;
//   - audiences: a view opened for one member (`params.user`, `audienceOf`) reaches only that
//     member's connections and the runtime's own (in process); the others neither see it nor
//     write or act on it (statewalker-platform#324);
//   - connection views (webrun-views' `of` and `client`: one connection's state of a shared view,
//     the explorer's window of rows) go when the last connection holding their client id ends
//     (statewalker/statewalker-root#909);
//   - typed changes (ADR fragment-declaration-api, point 12; statewalker/statewalker-root#1007): the
//     open objects whose type declares a change (`ViewType.on`) reload once per turn, however
//     many changes came, and once more for those that came during that reload (`changed`; the
//     runtime cell hears them on its workspace);
//   - a surface's tab: its type's name, `title` (as its `load` translated it into `data.title`),
//     `icon` and `place` go in each of its objects' data model at `/surface`, so a page names the
//     tab and places it with no client half (ADR point 5; statewalker/statewalker-root#1059);
//   - `socketPort`, a WebSocket as the hub's `Port`.

import { type CommandScope, withCaller } from "@statewalker/core.sdk";
import type { Component } from "@statewalker/core.sdk/a2ui";
import { reloadsOn, type ViewPlace, type ViewType } from "@statewalker/core.sdk/views";
import { serve } from "@statewalker/webrun-views";
import { type DeclarativeType, DeclarativeViews } from "@statewalker/webrun-views/declarative";
import type { Port } from "./page-protocol.js";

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

/** What a page knows of a surface with no client half (`/surface` in its data model): its view
 * type, the type's title, translated, and icon for its tab, and where it would like to open. */
export interface SurfaceTab {
  type: string;
  title?: string;
  icon?: string;
  place?: readonly ViewPlace[];
}

const GONE = "The page that asked for this is no longer connected";

/** Who asked is unknown: no caller equals it. */
const UNKNOWN = Symbol("unknown");

/** The token each action was asked with, by its input (an object of that action's alone). */
const askers = new WeakMap<object, string | undefined | typeof UNKNOWN>();

/** A fragment's view type as a declarative one: its actions get `scope`, its components valid
 * ids, its objects their tab (`/surface`). Made once per type, so the
 * hub sees one object per type. */
const declared = new WeakMap<ViewType, DeclarativeType<CommandScope>>();
function declarative(type: ViewType): DeclarativeType<CommandScope> {
  let out = declared.get(type);
  if (!out) {
    const actions = type.actions;
    const { title, icon } = type;
    const place = type.place && [type.place].flat();
    out = {
      ...type,
      data: [...new Set([...(type.data ?? []), "surface"])],
      async load(view, scope) {
        await type.load?.(view, scope);
        // a type with neither leaves the tab's name to the page, whatever `title` its data holds
        const named = title !== undefined || icon !== undefined;
        const loaded = named && typeof view.data.title === "string" ? view.data.title : title;
        view.data.surface = {
          type: type.type,
          ...(loaded !== undefined ? { title: loaded } : {}),
          ...(icon !== undefined ? { icon } : {}),
          ...(place?.length ? { place } : {}),
        } satisfies SurfaceTab;
      },
      components: (view) => identifiers(type.components(view).flat()),
      actions:
        actions &&
        Object.fromEntries(
          Object.entries(actions).map(([name, run]) => [
            name,
            ({ context, ...rest }) => {
              // it waited its turn: the id it came under may be another connection's by now
              if (askers.has(rest.input) && askers.get(rest.input) !== context.caller)
                throw new Error(GONE);
              return run({ ...rest, scope: context });
            },
          ]),
        ),
    };
    declared.set(type, out);
  }
  return out;
}

/** Whom a view object is for: the member its `params.user` names (a view opened per principal:
 * fsm-process, chat, wiki), or undefined for a view every connection shares. */
export function audienceOf(object: { params?: unknown }): string | undefined {
  const params = object.params as Json | undefined;
  return typeof params?.user === "string" ? params.user : undefined;
}

/** The live connections' tokens by client id (connection -> its token). Several connections may
 * hold one id (a page reconnecting before its old socket is seen closed); each is removed by
 * itself when it stops. */
type Tokens = Map<string, Map<object, string | undefined>>;

/** The caller of an action by `client`: the token its live connections hold. "app" and an
 * in-process connection have none: the runtime's own work. An action waits its turn behind the
 * view's earlier work, so its page may be gone by then: it is refused, as it has no caller left.
 * Different tokens under one id (a page reconnecting with a refreshed token before its old
 * socket closes, a member logged in twice under one claimed id) refuse the action: it never runs
 * with no caller, as the runtime, nor with one connection's token lent to another
 * (statewalker-platform#325). Looked up when the action is asked and again when its turn comes:
 * another token by then refuses it too (`askers`). */
function callerOf(
  tokens: Tokens,
  live: ReadonlyMap<string, Set<object>>,
  client: string,
): string | undefined {
  if (client !== "app" && !live.get(client)?.size) throw new Error(GONE);
  const held = new Set(tokens.get(client)?.values());
  if (held.size > 1)
    throw new Error("This page's connection is ambiguous (more than one sign-in): reload the page");
  return [...held][0];
}

/** The id a client's page claimed: its client id without the user the hub put before it. The
 * runtime's own acts ("app") come from no page. */
const pageOf = (client: string, user: string | undefined): string | undefined =>
  client === "app" ? undefined : user === undefined ? client : client.slice(user.length + 1);

export class RuntimeViews extends DeclarativeViews<CommandScope> {
  /** The subscriber connections served now. */
  connections = 0;
  /** Called when a connection is served or stops (`members()` may have changed). */
  onServed?: () => void;
  /** The member each live connection was served as, and whether it only reads (none: an
   * in-process connection). */
  readonly #served = new Map<
    object,
    { user: string; readOnly: boolean; token?: string } | undefined
  >();
  /** The connections that only read (a user given "read" on the runtime), by client id. */
  readonly #readOnly: Set<string>;
  readonly #tokens: Tokens;
  /** The user of each client id an authenticated connection claimed. An id missing here is the
   * runtime's own (an in-process connection, or "app"). */
  readonly #users: Map<string, string>;
  /** The live connections under each client id, authenticated or not: its connection views go
   * with the last one. */
  readonly #clients: Map<string, Set<object>>;
  /** The fragments' view types, looked up live. */
  readonly #types: (type: string) => ViewType | undefined;
  /** The objects typed changes reload when this turn ends: one reload however many changes. */
  #pending: Set<string> | undefined;
  /** The objects a change's reload runs on now, and those a change came to meanwhile. */
  readonly #reloading = new Set<string>();
  readonly #again = new Set<string>();

  constructor(types: (type: string) => ViewType | undefined, scope: CommandScope) {
    const readOnly = new Set<string>();
    const tokens: Tokens = new Map();
    const users = new Map<string, string>();
    const clients = new Map<string, Set<object>>();
    super({
      // Looked up live: the types come and go with the runtime's fragments.
      types: (name) => {
        const type = types(name);
        return type && declarative(type);
      },
      context: scope,
      // View objects are shared, so an action acts for the connection that ran it.
      actionContext: (by) =>
        withCaller(scope, callerOf(tokens, clients, by), undefined, pageOf(by, users.get(by))),
      readOnly: (clientId) => readOnly.has(clientId),
    });
    this.#readOnly = readOnly;
    this.#tokens = tokens;
    this.#users = users;
    this.#clients = clients;
    this.#types = types;
    const run = this.hub.run.bind(this.hub);
    this.hub.run = async (r) => {
      const input = { ...r.input };
      try {
        askers.set(input, callerOf(tokens, clients, r.by));
      } catch {
        // refused at its turn; the hub's own `close` needs no caller and goes on
        askers.set(input, UNKNOWN);
      }
      return run({ ...r, input });
    };
    // A member's view reaches only that member (and the runtime's own connections): it is never
    // sent to another member, and their writes and actions on it are refused as for a view that
    // does not exist (webrun-views' `canSee`; DeclarativeViews takes no option for it).
    // A connection view stays its connection's alone (webrun-views' own `canSee`).
    const own = this.hub.access.canSee;
    this.hub.access.canSee = (clientId, object) => {
      if (own && !own(clientId, object)) return false;
      const audience = audienceOf(object as { params?: unknown });
      if (audience === undefined) return true;
      const user = this.#users.get(clientId);
      return user === undefined || user === audience;
    };
    // A member who only reads runs no action but those its type lets readers run, on a view of
    // their own; never on a view others share.
    const runs = this.hub.access.canRun;
    this.hub.access.canRun = (clientId, object, action) => {
      if (!runs || runs(clientId, object, action)) return true;
      const user = this.#users.get(clientId);
      return (
        user !== undefined &&
        user === audienceOf(object as { params?: unknown }) &&
        !!types(object.type)?.readerActions?.includes(action)
      );
    };
  }

  /** Writes fields as the app; the reload that follows is not awaited (see ViewsApi.update). */
  update(id: string, fields: Json): void {
    if (!this.hub.get(id)) return;
    for (const [field, value] of Object.entries(fields))
      this.hub.write({ id, field, value: value ?? null, by: "app" });
    void this.reload(id);
  }

  /** The live connections that see a view of `user`'s (`audienceOf`) and may act on it: that
   * member's own that do not only read (a reader runs no action, so cannot answer it), and the
   * in-process ones. Without `user`: every live connection. */
  connectionsOf(user?: string): number {
    if (user === undefined) return this.connections;
    let n = 0;
    for (const who of this.#served.values())
      if (who === undefined || (who.user === user && !who.readOnly)) n++;
    return n;
  }

  /** Whether a live connection claimed the id `page`, as `user`. */
  serves(page: string, user?: string): boolean {
    return this.#clients.has(user === undefined ? page : `${user}/${page}`);
  }

  /** The members served now, each with the tokens their live connections hold (a connection
   * with none is left out of `callers`). */
  members(): { user: string; callers: string[] }[] {
    const out = new Map<string, Set<string>>();
    for (const who of this.#served.values()) {
      if (!who) continue;
      const callers = out.get(who.user) ?? new Set<string>();
      if (who.token) callers.add(who.token);
      out.set(who.user, callers);
    }
    return [...out].map(([user, callers]) => ({ user, callers: [...callers] }));
  }

  list(): string[] {
    return this.hub.list().map((o) => o.id);
  }

  /** A typed change was announced (`Workspace.publish`): every open object whose type declares
   * it (`ViewType.on`), and whose type's filter of it, if any, picks it by `payload` and its
   * params (`reloadsOn`), reloads once when this turn's synchronous work ends, however many changes
   * came. Changes that arrive while its reload runs (a command's later awaited steps) reload it
   * once more after that reload, not once each. Returns the ids it scheduled. */
  changed(change: string, payload?: unknown): string[] {
    const hit = this.hub
      .list()
      .filter((o) =>
        // a filter of its type picks by the change's payload and the object's params
        reloadsOn(this.#types(o.type)?.on, change, payload, () => this.get(o.id)?.params ?? {}),
      )
      .map((o) => o.id);
    if (!hit.length) return hit;
    if (!this.#pending) {
      const pending = new Set<string>();
      this.#pending = pending;
      // a microtask, not a timer: the reload starts while the object that heard the change is
      // still running, never after its host closed it
      queueMicrotask(() => {
        this.#pending = undefined;
        for (const id of pending) this.#reloadOnce(id);
      });
    }
    for (const id of hit) this.#pending.add(id);
    return hit;
  }

  /** Reloads `id` for a change, or, while a change's reload of it runs, once more after it. */
  #reloadOnce(id: string): void {
    if (this.#reloading.has(id)) {
      this.#again.add(id);
      return;
    }
    if (!this.hub.get(id)) return; // closed meanwhile: nothing to show
    this.#reloading.add(id);
    void this.reload(id)
      .catch(() => {
        // a failing load keeps what the object showed
      })
      .finally(() => {
        this.#reloading.delete(id);
        if (this.#again.delete(id)) this.#reloadOnce(id);
      });
  }

  #forget(client: string, connection: object) {
    const held = this.#tokens.get(client);
    held?.delete(connection);
    if (held && !held.size) {
      this.#tokens.delete(client);
      this.#users.delete(client);
    }
    const live = this.#clients.get(client);
    live?.delete(connection);
    if (live && !live.size) {
      this.#clients.delete(client);
      this.disconnected(client);
    }
  }

  /** `connection` claimed `client`: kept until it ends or says another hello. */
  #claim(client: string, connection: object) {
    const live = this.#clients.get(client) ?? new Set<object>();
    live.add(connection);
    this.#clients.set(client, live);
  }

  /** Serves the hub to one subscriber connection (webrun-views' server stub). `as`: the
   * authenticated user, whose client ids are "<user>/<claimed id>"; `readOnly`: they only read;
   * `token`: theirs, kept on the server for their actions (`CommandScope.caller`). */
  serve(port: Port, as?: { user: string; readOnly: boolean; token?: string }): () => void {
    this.connections++;
    const connection = {}; // this connection, as the key of its token under each id it claims
    this.#served.set(
      connection,
      as && {
        user: as.user,
        readOnly: as.readOnly,
        ...(as.token ? { token: as.token } : {}),
      },
    );
    this.onServed?.();
    const ids = new Set<string>(); // the client id it claimed
    const stop = serve(this.hub, port, {
      clientId: (claimed) => {
        // the runtime's own connection (in process) keeps the id it claims
        const id = as ? `${as.user}/${claimed}` : claimed;
        // a new hello moves it (a hello again under the same id keeps its connection views)
        for (const other of ids) if (other !== id) this.#forget(other, connection);
        ids.clear();
        ids.add(id);
        this.#claim(id, connection);
        if (!as) return id;
        if (as.readOnly) this.#readOnly.add(id);
        else this.#readOnly.delete(id);
        this.#users.set(id, as.user);
        const held = this.#tokens.get(id) ?? new Map<object, string | undefined>();
        held.set(connection, as.token);
        this.#tokens.set(id, held);
        return id;
      },
    });
    let stopped = false;
    return () => {
      if (!stopped) this.connections--;
      if (!stopped) for (const id of ids) this.#forget(id, connection);
      if (this.#served.delete(connection)) this.onServed?.();
      stopped = true;
      stop();
    };
  }
}

export { type Port, socketPort } from "./page-protocol.js";
